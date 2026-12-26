import { AUTH_TRANSLATIONS_EXTRA } from './authTranslationsExtra';

export type Locale =
  | 'en'
  | 'hi'
  | 'mr'
  | 'bn'
  | 'te'
  | 'ta'
  | 'gu'
  | 'kn'
  | 'ml'
  | 'pa'
  | 'ur'
  | 'or'
  | 'as';

export const SUPPORTED_LOCALES: readonly Locale[] = [
  'en',
  'hi',
  'mr',
  'bn',
  'te',
  'ta',
  'gu',
  'kn',
  'ml',
  'pa',
  'ur',
  'or',
  'as',
] as const;

export const LOCALE_LABELS: Record<Locale, string> = {
  en: 'English',
  hi: 'हिन्दी',
  mr: 'मराठी',
  bn: 'বাংলা',
  te: 'తెలుగు',
  ta: 'தமிழ்',
  gu: 'ગુજરાતી',
  kn: 'ಕನ್ನಡ',
  ml: 'മലയാളം',
  pa: 'ਪੰਜਾਬੀ',
  ur: 'اردو',
  or: 'ଓଡ଼ିଆ',
  as: 'অসমীয়া',
};

export const LOCALE_ENGLISH_NAMES: Record<Locale, string> = {
  en: 'English',
  hi: 'Hindi',
  mr: 'Marathi',
  bn: 'Bengali',
  te: 'Telugu',
  ta: 'Tamil',
  gu: 'Gujarati',
  kn: 'Kannada',
  ml: 'Malayalam',
  pa: 'Punjabi',
  ur: 'Urdu',
  or: 'Odia',
  as: 'Assamese',
};

export interface Translations {
  // Shared
  chipScan: string;
  chipContext: string;
  chipTracking: string;
  availableIn: string;
  sampleBadge: string;
  samplePreviewBanner: string;
  exitPreview: string;

  // Auth screen
  authHeadlineLine1: string;
  authHeadlineLine2: string;
  authSubtitle: string;
  signInTitle: string;
  registerTitle: string;
  forgotTitle: string;
  identifierLabel: string;
  identifierPlaceholder: string;
  fullNameLabel: string;
  fullNamePlaceholder: string;
  passwordLabel: string;
  passwordPlaceholder: string;
  confirmPasswordLabel: string;
  confirmPasswordPlaceholder: string;
  showPassword: string;
  hidePassword: string;
  signInButton: string;
  signingIn: string;
  registerButton: string;
  creatingAccount: string;
  resetButton: string;
  sendingReset: string;
  forgotPassword: string;
  noAccount: string;
  createAccount: string;
  haveAccount: string;
  backToSignIn: string;
  supabaseNotConfiguredTitle: string;
  supabaseNotConfiguredBody: string;
  previewDashboardCta: string;
  previewNote: string;
  termsNote: string;
  validationIdentifierRequired: string;
  validationIdentifierInvalid: string;
  validationPasswordRequired: string;
  validationPasswordMin: string;
  validationNameRequired: string;
  validationConfirmMismatch: string;
  validationPhoneReset: string;

  // Greetings
  goodMorning: string;
  goodAfternoon: string;
  goodEvening: string;
  goodNight: string;
  greetingSubtitleMorning: string;
  greetingSubtitleAfternoon: string;
  greetingSubtitleEvening: string;
  greetingSubtitleNight: string;

  // Dashboard
  heroTitle: string;
  heroSubtitle: string;
  scanMyCrop: string;
  myFarms: string;
  totalFields: string;
  overallCropHealth: string;
  needsAttention: string;
  allClearTitle: string;
  allClearBody: string;
  viewDetails: string;
  recentActivity: string;
  viewAll: string;
  noActivityTitle: string;
  noActivityBody: string;
  noNotifications: string;
  notificationsTitle: string;
  moduleUnavailableTitle: string;
  moduleUnavailableBody: string;
  close: string;
  signOut: string;
  goToSignIn: string;
  accountDetails: string;
  signedInAs: string;
  previewAccountLabel: string;

  // Nav
  navHome: string;
  navScan: string;
  navMyFarm: string;
  navInsights: string;
  navProfile: string;
}

const en: Translations = {
  chipScan: 'AI Crop Scan',
  chipContext: 'Field Context',
  chipTracking: 'Farm Tracking',
  availableIn: 'Available in',
  sampleBadge: 'Sample',
  samplePreviewBanner: 'Visual preview using clearly labelled sample data — not connected to live authentication or database.',
  exitPreview: 'Sign In',

  authHeadlineLine1: 'Your crops. Your fields.',
  authHeadlineLine2: 'Smarter agricultural insights.',
  authSubtitle: 'Sign in to access crop health monitoring, field context and farm insights.',
  signInTitle: 'Sign In',
  registerTitle: 'Create Account',
  forgotTitle: 'Reset Password',
  identifierLabel: 'Email or Phone Number',
  identifierPlaceholder: 'you@example.com or +91 98765 43210',
  fullNameLabel: 'Full Name',
  fullNamePlaceholder: 'Enter your full name',
  passwordLabel: 'Password',
  passwordPlaceholder: 'Enter your password',
  confirmPasswordLabel: 'Confirm Password',
  confirmPasswordPlaceholder: 'Re-enter your password',
  showPassword: 'Show password',
  hidePassword: 'Hide password',
  signInButton: 'Sign In',
  signingIn: 'Signing in…',
  registerButton: 'Create Account',
  creatingAccount: 'Creating account…',
  resetButton: 'Send Reset Link',
  sendingReset: 'Sending link…',
  forgotPassword: 'Forgot password?',
  noAccount: 'New to AgriVision?',
  createAccount: 'Create an account',
  haveAccount: 'Already have an account?',
  backToSignIn: 'Back to Sign In',
  supabaseNotConfiguredTitle: 'Authentication not yet configured',
  supabaseNotConfiguredBody:
    'Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your frontend environment to enable real sign-in.',
  previewDashboardCta: 'Preview Home Dashboard (Sample Data)',
  previewNote: 'Opens visual preview only — does not sign you in.',
  termsNote: "By continuing, you agree to AgriVision's Terms of Service & Privacy Policy.",
  validationIdentifierRequired: 'Please enter your email address or phone number.',
  validationIdentifierInvalid: 'Enter a valid email address or 10–15 digit phone number.',
  validationPasswordRequired: 'Please enter your password.',
  validationPasswordMin: 'Password must be at least 8 characters long.',
  validationNameRequired: 'Please enter your full name.',
  validationConfirmMismatch: 'Passwords do not match.',
  validationPhoneReset: 'Password reset links require an email address.',

  goodMorning: 'Good Morning',
  goodAfternoon: 'Good Afternoon',
  goodEvening: 'Good Evening',
  goodNight: 'Good Night',
  greetingSubtitleMorning: "Let's take a look at your farm today.",
  greetingSubtitleAfternoon: 'Check how your fields are doing this afternoon.',
  greetingSubtitleEvening: 'Review your farm updates before dusk.',
  greetingSubtitleNight: 'Quiet hours on the farm. Your records are ready.',

  heroTitle: 'Check Your Crop Health',
  heroSubtitle: 'Scan your crop with AI and understand what needs attention.',
  scanMyCrop: 'Scan My Crop',
  myFarms: 'My Farms',
  totalFields: 'Total Fields',
  overallCropHealth: 'Overall Crop Health',
  needsAttention: 'Needs Your Attention',
  allClearTitle: 'No Active Alerts',
  allClearBody: 'Your connected fields have no reported alerts yet.',
  viewDetails: 'View Details',
  recentActivity: 'Recent Activity',
  viewAll: 'View All',
  noActivityTitle: 'No recent activity yet',
  noActivityBody: 'Crop scans and field observations will appear here once those modules are enabled.',
  noNotifications: 'No new notifications.',
  notificationsTitle: 'Notifications',
  moduleUnavailableTitle: 'Open from Navigation',
  moduleUnavailableBody:
    'Select Home, Scan, My Farm, Insights, Reports, or Profile from the navigation menu to open this module.',
  close: 'Close',
  signOut: 'Sign Out',
  goToSignIn: 'Go to Sign In',
  accountDetails: 'Account',
  signedInAs: 'Signed in as',
  previewAccountLabel: 'Visual Preview Mode (Unauthenticated)',

  navHome: 'Home',
  navScan: 'Scan',
  navMyFarm: 'My Farm',
  navInsights: 'Insights',
  navProfile: 'Profile',
};

const hi: Translations = {
  chipScan: 'AI फसल स्कैन',
  chipContext: 'खेत की स्थिति',
  chipTracking: 'फार्म ट्रैकिंग',
  availableIn: 'उपलब्ध भाषाएँ:',
  sampleBadge: 'नमूना',
  samplePreviewBanner: 'स्पष्ट रूप से चिह्नित नमूना डेटा के साथ दृश्य पूर्वावलोकन — लाइव लॉगिन या डेटाबेस से जुड़ा नहीं है।',
  exitPreview: 'लॉगिन करें',

  authHeadlineLine1: 'आपकी फसलें। आपके खेत।',
  authHeadlineLine2: 'बेहतर कृषि जानकारी।',
  authSubtitle: 'फसल स्वास्थ्य निगरानी, खेत की स्थिति और कृषि जानकारी के लिए साइन इन करें।',
  signInTitle: 'साइन इन करें',
  registerTitle: 'खाता बनाएँ',
  forgotTitle: 'पासवर्ड रीसेट करें',
  identifierLabel: 'ईमेल या फ़ोन नंबर',
  identifierPlaceholder: 'you@example.com या +91 98765 43210',
  fullNameLabel: 'पूरा नाम',
  fullNamePlaceholder: 'अपना पूरा नाम दर्ज करें',
  passwordLabel: 'पासवर्ड',
  passwordPlaceholder: 'अपना पासवर्ड दर्ज करें',
  confirmPasswordLabel: 'पासवर्ड की पुष्टि करें',
  confirmPasswordPlaceholder: 'पासवर्ड फिर से दर्ज करें',
  showPassword: 'पासवर्ड दिखाएँ',
  hidePassword: 'पासवर्ड छिपाएँ',
  signInButton: 'साइन इन करें',
  signingIn: 'साइन इन हो रहा है…',
  registerButton: 'खाता बनाएँ',
  creatingAccount: 'खाता बन रहा है…',
  resetButton: 'रीसेट लिंक भेजें',
  sendingReset: 'लिंक भेजा जा रहा है…',
  forgotPassword: 'पासवर्ड भूल गए?',
  noAccount: 'AgriVision पर नए हैं?',
  createAccount: 'नया खाता बनाएँ',
  haveAccount: 'पहले से खाता है?',
  backToSignIn: 'साइन इन पर वापस जाएँ',
  supabaseNotConfiguredTitle: 'प्रमाणीकरण अभी कॉन्फ़िगर नहीं है',
  supabaseNotConfiguredBody:
    'वास्तविक साइन-इन सक्षम करने के लिए VITE_SUPABASE_URL और VITE_SUPABASE_ANON_KEY जोड़ें।',
  previewDashboardCta: 'होम डैशबोर्ड पूर्वावलोकन (नमूना डेटा)',
  previewNote: 'केवल दृश्य पूर्वावलोकन खोलता है — लॉगिन नहीं करता।',
  termsNote: 'जारी रखकर आप AgriVision की सेवा शर्तों और गोपनीयता नीति से सहमत होते हैं।',
  validationIdentifierRequired: 'कृपया ईमेल या फ़ोन नंबर दर्ज करें।',
  validationIdentifierInvalid: 'मान्य ईमेल या 10–15 अंकों का फ़ोन नंबर दर्ज करें।',
  validationPasswordRequired: 'कृपया अपना पासवर्ड दर्ज करें।',
  validationPasswordMin: 'पासवर्ड कम से कम 8 अक्षरों का होना चाहिए।',
  validationNameRequired: 'कृपया अपना पूरा नाम दर्ज करें।',
  validationConfirmMismatch: 'पासवर्ड मेल नहीं खाते।',
  validationPhoneReset: 'पासवर्ड रीसेट लिंक के लिए ईमेल पता आवश्यक है।',

  goodMorning: 'सुप्रभात',
  goodAfternoon: 'नमस्कार',
  goodEvening: 'शुभ संध्या',
  goodNight: 'शुभ रात्रि',
  greetingSubtitleMorning: 'आइए आज आपके खेत पर एक नज़र डालें।',
  greetingSubtitleAfternoon: 'दोपहर में अपने खेत की स्थिति देखें।',
  greetingSubtitleEvening: 'शाम से पहले अपने खेत के अपडेट देखें।',
  greetingSubtitleNight: 'खेत में शांत समय। आपके रिकॉर्ड सुरक्षित हैं।',

  heroTitle: 'अपनी फसल का स्वास्थ्य जाँचें',
  heroSubtitle: 'AI से अपनी फसल स्कैन करें और समझें कि कहाँ ध्यान देने की ज़रूरत है।',
  scanMyCrop: 'मेरी फसल स्कैन करें',
  myFarms: 'मेरे फार्म',
  totalFields: 'कुल खेत',
  overallCropHealth: 'कुल फसल स्वास्थ्य',
  needsAttention: 'ध्यान देने योग्य',
  allClearTitle: 'कोई सक्रिय चेतावनी नहीं',
  allClearBody: 'आपके खेतों से अभी कोई चेतावनी रिपोर्ट नहीं हुई है।',
  viewDetails: 'विवरण देखें',
  recentActivity: 'हाल की गतिविधि',
  viewAll: 'सभी देखें',
  noActivityTitle: 'अभी कोई हाल की गतिविधि नहीं',
  noActivityBody: 'फ़सल स्कैन और खेत की टिप्पणियाँ इस मॉड्यूल के सक्षम होने पर यहाँ दिखेंगी।',
  noNotifications: 'कोई नई सूचना नहीं।',
  notificationsTitle: 'सूचनाएँ',
  moduleUnavailableTitle: 'अगले विकास चरण में उपलब्ध',
  moduleUnavailableBody:
    'यह मॉड्यूल अभी शुरू नहीं किया गया है। प्रमाणीकरण, होम डैशबोर्ड, फसल स्कैन और मेरा फार्म अभी उपलब्ध हैं।',
  close: 'बंद करें',
  signOut: 'साइन आउट',
  goToSignIn: 'साइन इन पर जाएँ',
  accountDetails: 'खाता',
  signedInAs: 'इस रूप में साइन इन',
  previewAccountLabel: 'दृश्य पूर्वावलोकन मोड (बिना लॉगिन)',

  navHome: 'होम',
  navScan: 'स्कैन',
  navMyFarm: 'मेरा फार्म',
  navInsights: 'विश्लेषण',
  navProfile: 'प्रोफ़ाइल',
};

const mr: Translations = {
  chipScan: 'AI पीक स्कॅन',
  chipContext: 'शेत संदर्भ',
  chipTracking: 'शेत ट्रॅकिंग',
  availableIn: 'उपलब्ध भाषा:',
  sampleBadge: 'नमुना',
  samplePreviewBanner: 'स्पष्टपणे चिन्हांकित नमुना डेटासह दृश्य पूर्वावलोकन — थेट लॉगिन किंवा डेटाबेसशी जोडलेले नाही.',
  exitPreview: 'लॉगिन करा',

  authHeadlineLine1: 'तुमची पिके. तुमची शेते.',
  authHeadlineLine2: 'अधिक स्मार्ट कृषी माहिती.',
  authSubtitle: 'पीक आरोग्य देखरेख, शेत संदर्भ आणि माहितीसाठी साइन इन करा.',
  signInTitle: 'साइन इन करा',
  registerTitle: 'खाते तयार करा',
  forgotTitle: 'पासवर्ड रीसेट करा',
  identifierLabel: 'ईमेल किंवा फोन नंबर',
  identifierPlaceholder: 'you@example.com किंवा +91 98765 43210',
  fullNameLabel: 'पूर्ण नाव',
  fullNamePlaceholder: 'तुमचे पूर्ण नाव लिहा',
  passwordLabel: 'पासवर्ड',
  passwordPlaceholder: 'तुमचा पासवर्ड लिहा',
  confirmPasswordLabel: 'पासवर्डची खात्री करा',
  confirmPasswordPlaceholder: 'पासवर्ड पुन्हा लिहा',
  showPassword: 'पासवर्ड दाखवा',
  hidePassword: 'पासवर्ड लपवा',
  signInButton: 'साइन इन करा',
  signingIn: 'साइन इन होत आहे…',
  registerButton: 'खाते तयार करा',
  creatingAccount: 'खाते तयार होत आहे…',
  resetButton: 'रीसेट लिंक पाठवा',
  sendingReset: 'लिंक पाठवत आहे…',
  forgotPassword: 'पासवर्ड विसरलात?',
  noAccount: 'AgriVision वर नवीन आहात?',
  createAccount: 'खाते तयार करा',
  haveAccount: 'आधीच खाते आहे?',
  backToSignIn: 'साइन इनवर परत जा',
  supabaseNotConfiguredTitle: 'प्रमाणीकरण अद्याप कॉन्फिगर केलेले नाही',
  supabaseNotConfiguredBody:
    'खरे साइन-इन सुरू करण्यासाठी VITE_SUPABASE_URL आणि VITE_SUPABASE_ANON_KEY जोडा.',
  previewDashboardCta: 'होम डॅशबोर्ड पूर्वावलोकन (नमुना डेटा)',
  previewNote: 'फक्त दृश्य पूर्वावलोकन उघडते — लॉगिन करत नाही.',
  termsNote: 'पुढे जाऊन आपण AgriVision च्या अटी आणि गोपनीयता धोरणास सहमती देता.',
  validationIdentifierRequired: 'कृपया ईमेल किंवा फोन नंबर प्रविष्ट करा.',
  validationIdentifierInvalid: 'वैध ईमेल किंवा 10–15 अंकी फोन नंबर प्रविष्ट करा.',
  validationPasswordRequired: 'कृपया तुमचा पासवर्ड प्रविष्ट करा.',
  validationPasswordMin: 'पासवर्ड किमान 8 अक्षरांचा असावा.',
  validationNameRequired: 'कृपया तुमचे पूर्ण नाव प्रविष्ट करा.',
  validationConfirmMismatch: 'पासवर्ड जुळत नाहीत.',
  validationPhoneReset: 'पासवर्ड रीसेट लिंकसाठी ईमेल पत्ता आवश्यक आहे.',

  goodMorning: 'सुप्रभात',
  goodAfternoon: 'नमस्कार',
  goodEvening: 'शुभ संध्याकाळ',
  goodNight: 'शुभ रात्री',
  greetingSubtitleMorning: 'चला आज तुमच्या शेतावर एक नजर टाकूया.',
  greetingSubtitleAfternoon: 'दुपारी तुमच्या शेताची स्थिती तपासा.',
  greetingSubtitleEvening: 'संध्याकाळपूर्वी तुमच्या शेतातील अपडेट्स पहा.',
  greetingSubtitleNight: 'शेतात शांत वेळ. तुमच्या नोंदी तयार आहेत.',

  heroTitle: 'तुमच्या पिकाचे आरोग्य तपासा',
  heroSubtitle: 'AI ने तुमचे पीक स्कॅन करा आणि कोणत्या भागाकडे लक्ष द्यावे ते समजून घ्या.',
  scanMyCrop: 'माझे पीक स्कॅन करा',
  myFarms: 'माझी शेते',
  totalFields: 'एकूण प्लॉट',
  overallCropHealth: 'एकूण पीक आरोग्य',
  needsAttention: 'लक्ष देणे आवश्यक',
  allClearTitle: 'कोणतीही सक्रिय सूचना नाही',
  allClearBody: 'तुमच्या शेतांसाठी अद्याप कोणतीही सूचना नाही.',
  viewDetails: 'तपशील पहा',
  recentActivity: 'अलीकडील घडामोडी',
  viewAll: 'सर्व पहा',
  noActivityTitle: 'अद्याप कोणतीही घडामोड नाही',
  noActivityBody: 'पीक स्कॅन आणि शेत नोंदी संबंधित मॉड्यूल्स सुरू झाल्यावर येथे दिसतील.',
  noNotifications: 'कोणत्याही नवीन सूचना नाहीत.',
  notificationsTitle: 'सूचना',
  moduleUnavailableTitle: 'पुढील टप्प्यात उपलब्ध',
  moduleUnavailableBody:
    'हे मॉड्यूल अद्याप सुरू केलेले नाही. प्रमाणीकरण, होम डॅशबोर्ड, पीक स्कॅन आणि माझे शेत सध्या उपलब्ध आहेत.',
  close: 'बंद करा',
  signOut: 'साइन आउट',
  goToSignIn: 'साइन इनवर जा',
  accountDetails: 'खाते',
  signedInAs: 'या नावाने साइन इन',
  previewAccountLabel: 'दृश्य पूर्वावलोकन मोड (लॉगिन नाही)',

  navHome: 'होम',
  navScan: 'स्कॅन',
  navMyFarm: 'माझे शेत',
  navInsights: 'विश्लेषण',
  navProfile: 'प्रोफाइल',
};

const withFallback = (override: Partial<Translations>): Partial<Translations> => override;

const bn = withFallback({
  goodMorning: 'সুপ্রভাত', goodAfternoon: 'শুভ অপরাহ্ন', goodEvening: 'শুভ সন্ধ্যা', goodNight: 'শুভ রাত্রি',
  heroTitle: 'আপনার ফসলের স্বাস্থ্য পরীক্ষা করুন', heroSubtitle: 'AI দিয়ে ফসল স্ক্যান করুন এবং কোথায় মনোযোগ দরকার তা বুঝুন।',
  scanMyCrop: 'ফসল স্ক্যান করুন', myFarms: 'আমার খামার', totalFields: 'মোট জমি', overallCropHealth: 'সামগ্রিক ফসলের স্বাস্থ্য',
  needsAttention: 'মনোযোগ প্রয়োজন', viewDetails: 'বিস্তারিত দেখুন', recentActivity: 'সাম্প্রতিক কার্যক্রম', viewAll: 'সব দেখুন',
  close: 'বন্ধ করুন', signOut: 'সাইন আউট', notificationsTitle: 'বিজ্ঞপ্তি', noNotifications: 'কোনো নতুন বিজ্ঞপ্তি নেই।',
  navHome: 'হোম', navScan: 'স্ক্যান', navMyFarm: 'আমার খামার', navInsights: 'বিশ্লেষণ', navProfile: 'প্রোফাইল',
});

const te = withFallback({
  goodMorning: 'శుభోదయం', goodAfternoon: 'శుభ మధ్యాహ్నం', goodEvening: 'శుభ సాయంత్రం', goodNight: 'శుభ రాత్రి',
  heroTitle: 'మీ పంట ఆరోగ్యాన్ని తనిఖీ చేయండి', heroSubtitle: 'AI తో మీ పంటను స్కాన్ చేసి ఏమి అవసరమో తెలుసుకోండి.',
  scanMyCrop: 'నా పంటను స్కాన్ చేయండి', myFarms: 'నా పొలాలు', totalFields: 'మొత్తం పొలాలు', overallCropHealth: 'మొత్తం పంట ఆరోగ్యం',
  needsAttention: 'శ్రద్ధ అవసరం', viewDetails: 'వివరాలు చూడండి', recentActivity: 'ఇటీవలి కార్యకలాపాలు', viewAll: 'అన్నీ చూడండి',
  close: 'మూసివేయండి', signOut: 'సైన్ అవుట్', notificationsTitle: 'నోటిఫికేషన్లు', noNotifications: 'కొత్త నోటిఫికేషన్లు లేవు.',
  navHome: 'హోమ్', navScan: 'స్కాన్', navMyFarm: 'నా పొలం', navInsights: 'విశ్లేషణ', navProfile: 'ప్రొఫైల్',
});

const ta = withFallback({
  goodMorning: 'காலை வணக்கம்', goodAfternoon: 'மதிய வணக்கம்', goodEvening: 'மாலை வணக்கம்', goodNight: 'இனிய இரவு',
  heroTitle: 'உங்கள் பயிர் ஆரோக்கியத்தைச் சரிபார்க்கவும்', heroSubtitle: 'AI மூலம் பயிரை ஸ்கேன் செய்து கவனம் செலுத்த வேண்டியதை அறியுங்கள்.',
  scanMyCrop: 'பயிரை ஸ்கேன் செய்', myFarms: 'என் பண்ணைகள்', totalFields: 'மொத்த வயல்கள்', overallCropHealth: 'மொத்த பயிர் ஆரோக்கியம்',
  needsAttention: 'கவனம் தேவை', viewDetails: 'விவரங்களைப் பார்', recentActivity: 'சமீபத்திய செயல்பாடு', viewAll: 'அனைத்தும் பார்',
  close: 'மூடு', signOut: 'வெளியேறு', notificationsTitle: 'அறிவிப்புகள்', noNotifications: 'புதிய அறிவிப்புகள் இல்லை.',
  navHome: 'முகப்பு', navScan: 'ஸ்கேன்', navMyFarm: 'என் பண்ணை', navInsights: 'பகுப்பாய்வு', navProfile: 'சுயவிவரம்',
});

const gu = withFallback({
  goodMorning: 'સુપ્રભાત', goodAfternoon: 'શુભ બપોર', goodEvening: 'શુભ સાંજ', goodNight: 'શુભ રાત્રિ',
  heroTitle: 'તમારા પાકનું સ્વાસ્થ્ય તપાસો', heroSubtitle: 'AI થી પાક સ્કેન કરો અને ક્યાં ધ્યાન આપવું તે સમજો.',
  scanMyCrop: 'પાક સ્કેન કરો', myFarms: 'મારા ખેતરો', totalFields: 'કુલ ખેતરો', overallCropHealth: 'કુલ પાક સ્વાસ્થ્ય',
  needsAttention: 'ધ્યાન આપો', viewDetails: 'વિગત જુઓ', recentActivity: 'તાજેતરની પ્રવૃત્તિ', viewAll: 'બધું જુઓ',
  close: 'બંધ કરો', signOut: 'સાઇન આઉટ', notificationsTitle: 'સૂચનાઓ', noNotifications: 'કોઈ નવી સૂચના નથી.',
  navHome: 'હોમ', navScan: 'સ્કેન', navMyFarm: 'મારું ખેતર', navInsights: 'વિશ્લેષણ', navProfile: 'પ્રોફાઇલ',
});

const kn = withFallback({
  goodMorning: 'ಶುಭೋದಯ', goodAfternoon: 'ಶುಭ ಮಧ್ಯಾಹ್ನ', goodEvening: 'ಶುಭ ಸಂಜೆ', goodNight: 'ಶುಭ ರಾತ್ರಿ',
  heroTitle: 'ನಿಮ್ಮ ಬೆಳೆ ಆರೋಗ್ಯವನ್ನು ಪರಿಶೀಲಿಸಿ', heroSubtitle: 'AI ಮೂಲಕ ಬೆಳೆ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ ಏನು ಗಮನಿಸಬೇಕು ಎಂದು ತಿಳಿಯಿರಿ.',
  scanMyCrop: 'ಬೆಳೆ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ', myFarms: 'ನನ್ನ ತೋಟಗಳು', totalFields: 'ಒಟ್ಟು ಹೊಲಗಳು', overallCropHealth: 'ಒಟ್ಟು ಬೆಳೆ ಆರೋಗ್ಯ',
  needsAttention: 'ಗಮನ ಅಗತ್ಯ', viewDetails: 'ವಿವರ ನೋಡಿ', recentActivity: 'ಇತ್ತೀಚಿನ ಚಟುವಟಿಕೆ', viewAll: 'ಎಲ್ಲ ನೋಡಿ',
  close: 'ಮುಚ್ಚಿ', signOut: 'ಸೈನ್ ಔಟ್', notificationsTitle: 'ಸೂಚನೆಗಳು', noNotifications: 'ಹೊಸ ಸೂಚನೆಗಳಿಲ್ಲ.',
  navHome: 'ಹೋಮ್', navScan: 'ಸ್ಕ್ಯಾನ್', navMyFarm: 'ನನ್ನ ತೋಟ', navInsights: 'ವಿಶ್ಲೇಷಣೆ', navProfile: 'ಪ್ರೊಫೈಲ್',
});

const ml = withFallback({
  goodMorning: 'സുപ്രഭാതം', goodAfternoon: 'ശുഭ ഉച്ചയ്ക്ക്', goodEvening: 'ശുഭ സന്ധ്യ', goodNight: 'ശുഭ രാത്രി',
  heroTitle: 'വിളയുടെ ആരോഗ്യം പരിശോധിക്കുക', heroSubtitle: 'AI ഉപയോഗിച്ച് വിള സ്കാൻ ചെയ്ത് ശ്രദ്ധിക്കേണ്ട കാര്യങ്ങൾ അറിയുക.',
  scanMyCrop: 'വിള സ്കാൻ ചെയ്യുക', myFarms: 'എന്റെ കൃഷിയിടങ്ങൾ', totalFields: 'ആകെ വയലുകൾ', overallCropHealth: 'ആകെ വിള ആരോഗ്യം',
  needsAttention: 'ശ്രദ്ധ ആവശ്യമാണ്', viewDetails: 'വിശദാംശങ്ങൾ കാണുക', recentActivity: 'സമീപകാല പ്രവർത്തനങ്ങൾ', viewAll: 'എല്ലാം കാണുക',
  close: 'അടയ്ക്കുക', signOut: 'സൈൻ ഔട്ട്', notificationsTitle: 'അറിയിപ്പുകൾ', noNotifications: 'പുതിയ അറിയിപ്പുകളില്ല.',
  navHome: 'ഹോം', navScan: 'സ്കാൻ', navMyFarm: 'എന്റെ കൃഷിയിടം', navInsights: 'വിശകലനം', navProfile: 'പ്രൊഫൈൽ',
});

const pa = withFallback({
  goodMorning: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ', goodAfternoon: 'ਸ਼ੁਭ ਦੁਪਹਿਰ', goodEvening: 'ਸ਼ੁਭ ਸ਼ਾਮ', goodNight: 'ਸ਼ੁਭ ਰਾਤਰੀ',
  heroTitle: 'ਆਪਣੀ ਫ਼ਸਲ ਦੀ ਸਿਹਤ ਜਾਂਚੋ', heroSubtitle: 'AI ਨਾਲ ਫ਼ਸਲ ਸਕੈਨ ਕਰੋ ਅਤੇ ਸਮਝੋ ਕਿ ਕਿੱਥੇ ਧਿਆਨ ਦੇਣਾ ਹੈ।',
  scanMyCrop: 'ਫ਼ਸਲ ਸਕੈਨ ਕਰੋ', myFarms: 'ਮੇਰੇ ਖੇਤ', totalFields: 'ਕੁੱਲ ਖੇਤ', overallCropHealth: 'ਕੁੱਲ ਫ਼ਸਲ ਸਿਹਤ',
  needsAttention: 'ਧਿਆਨ ਦਿਓ', viewDetails: 'ਵੇਰਵੇ ਵੇਖੋ', recentActivity: 'ਤਾਜ਼ਾ ਗਤੀਵਿਧੀ', viewAll: 'ਸਭ ਵੇਖੋ',
  close: 'ਬੰਦ ਕਰੋ', signOut: 'ਸਾਈਨ ਆਊਟ', notificationsTitle: 'ਸੂਚਨਾਵਾਂ', noNotifications: 'ਕੋਈ ਨਵੀਂ ਸੂਚਨਾ ਨਹੀਂ।',
  navHome: 'ਹੋਮ', navScan: 'ਸਕੈਨ', navMyFarm: 'ਮੇਰਾ ਖੇਤ', navInsights: 'ਵਿਸ਼ਲੇਸ਼ਣ', navProfile: 'ਪ੍ਰੋਫਾਈਲ',
});

const ur = withFallback({
  goodMorning: 'صبح بخیر', goodAfternoon: 'سہ پہر بخیر', goodEvening: 'شام بخیر', goodNight: 'شب بخیر',
  heroTitle: 'اپنی فصل کی صحت جانچیں', heroSubtitle: 'AI سے فصل اسکین کریں اور سمجھیں کہ کہاں توجہ درکار ہے۔',
  scanMyCrop: 'فصل اسکین کریں', myFarms: 'میرے فارم', totalFields: 'کل کھیت', overallCropHealth: 'مجموعی فصل کی صحت',
  needsAttention: 'توجہ درکار', viewDetails: 'تفصیل دیکھیں', recentActivity: 'حالیہ سرگرمی', viewAll: 'سب دیکھیں',
  close: 'بند کریں', signOut: 'سائن آؤٹ', notificationsTitle: 'اطلاعات', noNotifications: 'کوئی نئی اطلاع نہیں۔',
  navHome: 'ہوم', navScan: 'اسکین', navMyFarm: 'میرا فارم', navInsights: 'تجزیہ', navProfile: 'پروفائل',
});

const or = withFallback({
  goodMorning: 'ସୁପ୍ରଭାତ', goodAfternoon: 'ଶୁଭ ଅପରାହ୍ନ', goodEvening: 'ଶୁଭ ସନ୍ଧ୍ୟା', goodNight: 'ଶୁଭ ରାତ୍ରି',
  heroTitle: 'ଆପଣଙ୍କ ଫସଲର ସ୍ୱାସ୍ଥ୍ୟ ଯାଞ୍ଚ କରନ୍ତୁ', heroSubtitle: 'AI ଦ୍ୱାରା ଫସଲ ସ୍କାନ କରନ୍ତୁ ଏବଂ କଣ ଆବଶ୍ୟକ ଜାଣନ୍ତୁ।',
  scanMyCrop: 'ଫସଲ ସ୍କାନ କରନ୍ତୁ', myFarms: 'ମୋର ଚାଷଜମି', totalFields: 'ମୋଟ ଜମି', overallCropHealth: 'ସାମଗ୍ରିକ ଫସଲ ସ୍ୱାସ୍ଥ୍ୟ',
  needsAttention: 'ଧ୍ୟାନ ଆବଶ୍ୟକ', viewDetails: 'ବିବରଣୀ ଦେଖନ୍ତୁ', recentActivity: 'ସାମ୍ପ୍ରତିକ କାର୍ଯ୍ୟକଳାପ', viewAll: 'ସବୁ ଦେଖନ୍ତୁ',
  close: 'ବନ୍ଦ କରନ୍ତୁ', signOut: 'ସାଇନ୍ ଆଉଟ୍', notificationsTitle: 'ସୂଚନା', noNotifications: 'କୌଣସି ନୂଆ ସୂଚନା ନାହିଁ।',
  navHome: 'ହୋମ୍', navScan: 'ସ୍କାନ', navMyFarm: 'ମୋର ଜମି', navInsights: 'ବିଶ୍ଳେଷଣ', navProfile: 'ପ୍ରୋଫାଇଲ୍',
});

const as_ = withFallback({
  goodMorning: 'সুপ্ৰভাত', goodAfternoon: 'শুভ বিয়লি', goodEvening: 'শুভ সন্ধ্যা', goodNight: 'শুভ ৰাত্ৰি',
  heroTitle: 'আপোনাৰ শস্যৰ স্বাস্থ্য পৰীক্ষা কৰক', heroSubtitle: 'AI ৰে শস্য স্কেন কৰক আৰু ক’ত মনোযোগ দিব লাগিব বুজক।',
  scanMyCrop: 'শস্য স্কেন কৰক', myFarms: 'মোৰ পথাৰসমূহ', totalFields: 'মুঠ পথাৰ', overallCropHealth: 'সামগ্ৰিক শস্য স্বাস্থ্য',
  needsAttention: 'মনোযোগ প্ৰয়োজন', viewDetails: 'বিৱৰণ চাওক', recentActivity: 'শেহতীয়া কাৰ্যকলাপ', viewAll: 'সকলো চাওক',
  close: 'বন্ধ কৰক', signOut: 'চাইন আউট', notificationsTitle: 'জাননী', noNotifications: 'কোনো নতুন জাননী নাই।',
  navHome: 'হোম', navScan: 'স্কেন', navMyFarm: 'মোৰ পথাৰ', navInsights: 'বিশ্লেষণ', navProfile: 'প্ৰ’ফাইল',
});

const withExtra = (code: Locale, override: Partial<Translations>): Translations => ({
  ...en,
  ...(AUTH_TRANSLATIONS_EXTRA[code] ?? {}),
  ...override,
});

export const TRANSLATIONS: Record<Locale, Translations> = {
  en,
  hi,
  mr,
  bn: withExtra('bn', bn),
  te: withExtra('te', te),
  ta: withExtra('ta', ta),
  gu: withExtra('gu', gu),
  kn: withExtra('kn', kn),
  ml: withExtra('ml', ml),
  pa: withExtra('pa', pa),
  ur: withExtra('ur', ur),
  or: withExtra('or', or),
  as: withExtra('as', as_),
};
