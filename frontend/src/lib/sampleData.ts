import activityLeafImg from '../assets/activity-leaf.jpg';
import activityFieldImg from '../assets/activity-field.jpg';

/**
 * Clearly labelled SAMPLE DATA strictly for visual development preview
 * when real Supabase authentication/database modules are not yet connected.
 * Never treated as live farmer records or real AI outputs.
 */
export interface DashboardMetrics {
  farmsCount: number | null;
  fieldsCount: number | null;
  healthPercent: number | null;
  isSample: boolean;
}

export interface DashboardAlert {
  id: string;
  title: string;
  summary: string;
  details: string;
  fieldLabel: string;
  isSample: boolean;
}

export interface DashboardActivity {
  id: string;
  title: string;
  subtitle: string;
  timestampLabel: string;
  thumbnail: string;
  isSample: boolean;
}

export const SAMPLE_METRICS: DashboardMetrics = {
  farmsCount: 2,
  fieldsCount: 5,
  healthPercent: 92,
  isSample: true,
};

export const SAMPLE_ALERT: DashboardAlert = {
  id: 'sample-alert-1',
  title: 'Needs Your Attention',
  summary: 'Sample Field A — Placeholder monitoring notice for layout preview.',
  details:
    'This is clearly labelled sample content shown only in visual preview mode. Live crop stress alerts will come from the backend analysis pipeline once configured.',
  fieldLabel: 'Sample Field A',
  isSample: true,
};

export const SAMPLE_ACTIVITIES: DashboardActivity[] = [
  {
    id: 'sample-act-1',
    title: 'Crop Image Analyzed',
    subtitle: 'Sample Field A',
    timestampLabel: 'Sample • 8:42 AM',
    thumbnail: activityLeafImg,
    isSample: true,
  },
  {
    id: 'sample-act-2',
    title: 'Field Observation Saved',
    subtitle: 'Sample Field B',
    timestampLabel: 'Sample • Yesterday',
    thumbnail: activityFieldImg,
    isSample: true,
  },
];

export const EMPTY_METRICS: DashboardMetrics = {
  farmsCount: null,
  fieldsCount: null,
  healthPercent: null,
  isSample: false,
};
