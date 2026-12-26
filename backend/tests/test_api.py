import io
from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.auth import AuthenticatedUser, get_current_user
from app.database import Base, get_db
from app.main import app

USER_A = AuthenticatedUser(
    id="11111111-1111-1111-1111-111111111111",
    email="farmer-a@example.com",
    phone=None,
    token="token-a",
    user_metadata={"full_name": "Farmer A"},
)

USER_B = AuthenticatedUser(
    id="22222222-2222-2222-2222-222222222222",
    email="farmer-b@example.com",
    phone=None,
    token="token-b",
    user_metadata={"full_name": "Farmer B"},
)


@pytest.fixture()
def test_env():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
        future=True,
    )
    TestingSession = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)
    Base.metadata.create_all(bind=engine)

    def override_get_db():
        db = TestingSession()
        try:
            yield db
        finally:
            db.close()

    current = {"user": USER_A}

    async def override_get_current_user():
        return current["user"]

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_current_user] = override_get_current_user

    client = TestClient(app)
    yield client, current
    app.dependency_overrides.clear()
    Base.metadata.drop_all(bind=engine)


def test_health_endpoint(test_env):
    client, _ = test_env
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


def test_auth_required_without_override():
    app.dependency_overrides.clear()
    client = TestClient(app)
    res = client.get("/api/v1/farms")
    assert res.status_code == 401
    assert res.json()["success"] is False


def test_profile_get_and_update(test_env):
    client, _ = test_env
    res = client.get("/api/v1/profile/me")
    assert res.status_code == 200
    assert res.json()["data"]["id"] == USER_A.id
    assert res.json()["data"]["full_name"] == "Farmer A"

    upd = client.patch(
        "/api/v1/profile/me",
        json={"region": "Maharashtra", "preferred_language": "mr", "area_unit": "hectares"},
    )
    assert upd.status_code == 200
    data = upd.json()["data"]
    assert data["region"] == "Maharashtra"
    assert data["preferred_language"] == "mr"
    assert data["area_unit"] == "hectares"


def test_farm_field_observation_crud_and_isolation(test_env):
    client, current = test_env

    # Create farm as User A
    farm_res = client.post(
        "/api/v1/farms",
        json={"name": "North Plot", "location": "Test District", "total_area_acres": 12.5},
    )
    assert farm_res.status_code == 201
    farm_id = farm_res.json()["data"]["id"]

    # Create field inside farm
    field_res = client.post(
        "/api/v1/fields",
        json={
            "farm_id": farm_id,
            "name": "Field A",
            "crop_type": "Wheat",
            "growth_stage": "Vegetative",
            "area_acres": 6.0,
            "status": "attention",
        },
    )
    assert field_res.status_code == 201
    field_id = field_res.json()["data"]["id"]

    # Create observation
    obs_res = client.post(
        "/api/v1/observations",
        json={"farm_id": farm_id, "field_id": field_id, "note": "Leaf tip yellowing observed", "status_tag": "attention"},
    )
    assert obs_res.status_code == 201

    # Filter & paginate farms
    list_res = client.get("/api/v1/farms?search=North&limit=10&offset=0")
    assert list_res.status_code == 200
    assert list_res.json()["data"]["total"] == 1
    assert len(list_res.json()["data"]["items"][0]["fields"]) == 1

    # Cross-user isolation: User B cannot read/update/delete User A's farm or field
    current["user"] = USER_B
    assert client.get(f"/api/v1/farms/{farm_id}").status_code == 404
    assert client.patch(f"/api/v1/farms/{farm_id}", json={"name": "Hijack"}).status_code == 404
    assert client.delete(f"/api/v1/farms/{farm_id}").status_code == 404
    assert client.get("/api/v1/farms").json()["data"]["total"] == 0
    assert client.post("/api/v1/fields", json={"farm_id": farm_id, "name": "Bad"}).status_code == 404

    # Back to User A: update and delete
    current["user"] = USER_A
    assert client.patch(f"/api/v1/farms/{farm_id}", json={"name": "North Plot Updated"}).status_code == 200
    assert client.delete(f"/api/v1/farms/{farm_id}").status_code == 200
    assert client.get(f"/api/v1/farms/{farm_id}").status_code == 404


def test_scan_report_and_storage_upload(test_env):
    client, current = test_env

    # Create scan (auto-creates pending report shell)
    scan_res = client.post(
        "/api/v1/scans",
        json={
            "method": "single",
            "file_names": ["leaf.jpg"],
            "total_size_bytes": 1234,
            "media_count": 1,
            "crop_type": "Wheat",
            "growth_stage": "Vegetative",
        },
    )
    assert scan_res.status_code == 201
    scan_id = scan_res.json()["data"]["id"]

    # Paired report exists & is accessible by scan_id
    rep_res = client.get(f"/api/v1/reports/{scan_id}")
    assert rep_res.status_code == 200
    assert rep_res.json()["data"]["status"] == "pending_backend"

    # Reject unsupported MIME type
    bad_file = ("files", ("notes.txt", io.BytesIO(b"hello"), "text/plain"))
    bad_res = client.post(f"/api/v1/scans/{scan_id}/media", files=[bad_file])
    assert bad_res.status_code == 415

    # Mock Supabase Storage upload & signed URL
    fake_path = f"{USER_A.id}/{scan_id}/123_leaf.jpg"
    with patch("app.routers.scans.upload_object", new=AsyncMock(return_value=fake_path)), \
         patch("app.routers.scans.create_signed_url", new=AsyncMock(return_value="https://signed.example/leaf.jpg")), \
         patch("app.routers.scans.delete_objects", new=AsyncMock(return_value=None)):
        good_file = ("files", ("leaf.jpg", io.BytesIO(b"\xff\xd8\xff\xe0"), "image/jpeg"))
        up_res = client.post(f"/api/v1/scans/{scan_id}/media", files=[good_file])
        assert up_res.status_code == 200
        assert up_res.json()["data"]["storage_paths"] == [fake_path]

        url_res = client.get(f"/api/v1/scans/{scan_id}/media-urls")
        assert url_res.status_code == 200
        assert url_res.json()["data"] == ["https://signed.example/leaf.jpg"]

        # Cross-user block for User B
        current["user"] = USER_B
        assert client.get(f"/api/v1/scans/{scan_id}").status_code == 404
        assert client.get(f"/api/v1/reports/{scan_id}").status_code == 404

        # Delete as owner
        current["user"] = USER_A
        del_res = client.delete(f"/api/v1/scans/{scan_id}")
        assert del_res.status_code == 200
