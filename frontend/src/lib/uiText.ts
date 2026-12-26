import type { Locale } from './i18n';
import { UI_EXTRA_1 } from './uiTextExtra1';
import { UI_EXTRA_2 } from './uiTextExtra2';

const EXTRA_UI = { ...UI_EXTRA_1, ...UI_EXTRA_2 };

export const REPORT_TEXT: Partial<Record<Locale, {
  pageTitle: string;
  backToReports: string;
  shareReport: string;
  printPdf: string;
  downloadPdf: string;
  generating: string;
  pdfDownloaded: string;
  pdfErrorPrefix: string;
  pdfSignInRequired: string;
  pdfPreviewNotice: string;
  copiedToast: string;
  shareUnavailable: string;
  loadingReport: string;
  notFoundTitle: string;
  notFoundBody: string;
  openReports: string;
  scanCrop: string;
  cropLabel: string;
  overallHealth: string;
  detectedCondition: string;
  confidence: string;
  visibleStress: string;
  qualitative: string;
  modelEstimated: string;
  assessmentHeading: string;
  visualEvidence: string;
  visualLegendHealthy: string;
  visualLegendStress: string;
  visualLegendDamage: string;
  detectedRegions: string;
  maskLabel: string;
  nextStepsHeading: string;
  noRecsFallback: string;
  fieldNotesHeading: string;
  techDetails: string;
  backToAnalysis: string;
  allReports: string;
  severityLabel: string;
  similarSpecies: string;
  unlinkedField: string;
  pendingAnalysis: string;
  healthy: string;
  moderateStress: string;
  unhealthy: string;
  inconclusive: string;
}>> = {
  en: {
    pageTitle: 'Crop Health Report',
    backToReports: 'Back to Reports',
    shareReport: 'Share report',
    printPdf: 'Print / PDF',
    downloadPdf: 'Download PDF',
    generating: 'Generating…',
    pdfDownloaded: 'PDF report downloaded.',
    pdfErrorPrefix: 'Could not download PDF: ',
    pdfSignInRequired: 'Please sign in to download your PDF report.',
    pdfPreviewNotice: 'Preview mode uses sample data. Sign in to generate and download real PDF reports.',
    copiedToast: 'Report summary copied.',
    shareUnavailable: 'Sharing is unavailable in this browser.',
    loadingReport: 'Loading report…',
    notFoundTitle: 'Report Not Found',
    notFoundBody: 'No saved scan matches this report. Open a report from Insights → Reports or scan a crop.',
    openReports: 'Open Reports',
    scanCrop: 'Scan Crop',
    cropLabel: 'Crop / Plant',
    overallHealth: 'Overall Crop Health',
    detectedCondition: 'Detected Condition',
    confidence: 'Confidence',
    visibleStress: 'Visible stress',
    qualitative: 'Qualitative assessment',
    modelEstimated: 'Model-estimated',
    assessmentHeading: 'Assessment & Visible Symptoms',
    visualEvidence: 'Visual Evidence',
    visualLegendHealthy: 'Healthy',
    visualLegendStress: 'Possible Stress',
    visualLegendDamage: 'Damage / Lesion',
    detectedRegions: 'Detected Regions',
    maskLabel: 'Foliage & Stress Mask',
    nextStepsHeading: 'Recommended Next Steps',
    noRecsFallback: 'Monitor the affected area closely and consult a local agronomist if symptoms spread.',
    fieldNotesHeading: 'Recent Field Notes',
    techDetails: 'Technical Details (Optional)',
    backToAnalysis: 'Back to Analysis',
    allReports: 'All Reports',
    severityLabel: 'severity',
    similarSpecies: 'Similar species to consider:',
    unlinkedField: 'Unlinked Field',
    pendingAnalysis: 'Pending Analysis',
    healthy: 'Healthy',
    moderateStress: 'Moderate Stress',
    unhealthy: 'Unhealthy',
    inconclusive: 'Assessment Inconclusive',
  },
  hi: {
    pageTitle: 'फसल स्वास्थ्य रिपोर्ट',
    backToReports: 'रिपोर्ट पर वापस जाएँ',
    shareReport: 'रिपोर्ट साझा करें',
    printPdf: 'प्रिंट / PDF',
    downloadPdf: 'PDF डाउनलोड करें',
    generating: 'तैयार हो रही है…',
    pdfDownloaded: 'PDF रिपोर्ट डाउनलोड हो गई।',
    pdfErrorPrefix: 'PDF डाउनलोड नहीं हो सकी: ',
    pdfSignInRequired: 'PDF रिपोर्ट डाउनलोड करने के लिए कृपया साइन इन करें।',
    pdfPreviewNotice: 'पूर्वावलोकन मोड में नमूना डेटा है। वास्तविक PDF रिपोर्ट के लिए साइन इन करें।',
    copiedToast: 'रिपोर्ट सारांश कॉपी किया गया।',
    shareUnavailable: 'इस ब्राउज़र में साझा करना उपलब्ध नहीं है।',
    loadingReport: 'रिपोर्ट लोड हो रही है…',
    notFoundTitle: 'रिपोर्ट नहीं मिली',
    notFoundBody: 'इस रिपोर्ट से कोई सहेजा गया स्कैन मेल नहीं खाता। इनसाइट्स → रिपोर्ट खोलें या फसल स्कैन करें।',
    openReports: 'रिपोर्ट खोलें',
    scanCrop: 'फसल स्कैन करें',
    cropLabel: 'फसल / पौधा',
    overallHealth: 'कुल फसल स्वास्थ्य',
    detectedCondition: 'पहचानी गई स्थिति',
    confidence: 'विश्वास स्तर',
    visibleStress: 'दिखने वाला तनाव',
    qualitative: 'गुणात्मक मूल्यांकन',
    modelEstimated: 'मॉडल अनुमानित',
    assessmentHeading: 'मूल्यांकन और दिखने वाले लक्षण',
    visualEvidence: 'दृश्य प्रमाण',
    visualLegendHealthy: 'स्वस्थ',
    visualLegendStress: 'संभावित तनाव',
    visualLegendDamage: 'क्षति / धब्बे',
    detectedRegions: 'पहचाने गए क्षेत्र',
    maskLabel: 'पत्ती और तनाव मास्क',
    nextStepsHeading: 'सुझाए गए अगले कदम',
    noRecsFallback: 'प्रभावित हिस्से पर नज़र रखें और लक्षण बढ़ने पर स्थानीय कृषि विशेषज्ञ से सलाह लें।',
    fieldNotesHeading: 'हाल के खेत नोट्स',
    techDetails: 'तकनीकी विवरण (वैकल्पिक)',
    backToAnalysis: 'विश्लेषण पर वापस जाएँ',
    allReports: 'सभी रिपोर्ट',
    severityLabel: 'गंभीरता',
    similarSpecies: 'मिलती-जुलती प्रजातियाँ:',
    unlinkedField: 'असंबद्ध खेत',
    pendingAnalysis: 'विश्लेषण बाकी है',
    healthy: 'स्वस्थ',
    moderateStress: 'मध्यम तनाव',
    unhealthy: 'अस्वस्थ',
    inconclusive: 'मूल्यांकन अनिश्चित',
  },
  mr: {
    pageTitle: 'पीक आरोग्य अहवाल',
    backToReports: 'अहवालांवर परत जा',
    shareReport: 'अहवाल शेअर करा',
    printPdf: 'प्रिंट / PDF',
    downloadPdf: 'PDF डाउनलोड करा',
    generating: 'तयार होत आहे…',
    pdfDownloaded: 'PDF अहवाल डाउनलोड झाला.',
    pdfErrorPrefix: 'PDF डाउनलोड होऊ शकला नाही: ',
    pdfSignInRequired: 'PDF अहवाल डाउनलोड करण्यासाठी कृपया साइन इन करा.',
    pdfPreviewNotice: 'पूर्वावलोकन मोडमध्ये नमुना डेटा आहे. खऱ्या PDF अहवालासाठी साइन इन करा.',
    copiedToast: 'अहवाल सारांश कॉपी केला.',
    shareUnavailable: 'या ब्राउझरमध्ये शेअरिंग उपलब्ध नाही.',
    loadingReport: 'अहवाल लोड होत आहे…',
    notFoundTitle: 'अहवाल सापडला नाही',
    notFoundBody: 'या अहवालाशी जुळणारे कोणतेही स्कॅन आढळले नाही. इनसाइट्स → अहवाल उघडा किंवा पीक स्कॅन करा.',
    openReports: 'अहवाल उघडा',
    scanCrop: 'पीक स्कॅन करा',
    cropLabel: 'पीक / वनस्पती',
    overallHealth: 'एकूण पीक आरोग्य',
    detectedCondition: 'आढळलेली स्थिती',
    confidence: 'विश्वास पातळी',
    visibleStress: 'दिसणारा ताण',
    qualitative: 'गुणात्मक मूल्यमापन',
    modelEstimated: 'मॉडेल अंदाज',
    assessmentHeading: 'मूल्यमापन आणि दिसणारी लक्षणे',
    visualEvidence: 'दृश्य पुरावा',
    visualLegendHealthy: 'निरोगी',
    visualLegendStress: 'संभाव्य ताण',
    visualLegendDamage: 'नुकसान / डाग',
    detectedRegions: 'आढळलेले भाग',
    maskLabel: 'पान आणि ताण मास्क',
    nextStepsHeading: 'सुचवलेली पुढील पावले',
    noRecsFallback: 'प्रभावित भागावर लक्ष ठेवा आणि लक्षणे वाढल्यास स्थानिक कृषी तज्ज्ञांचा सल्ला घ्या.',
    fieldNotesHeading: 'अलीकडील शेतातील नोंदी',
    techDetails: 'तांत्रिक तपशील (ऐच्छिक)',
    backToAnalysis: 'विश्लेषणावर परत जा',
    allReports: 'सर्व अहवाल',
    severityLabel: 'तीव्रता',
    similarSpecies: 'समान प्रजाती:',
    unlinkedField: 'जोडलेले नाही',
    pendingAnalysis: 'विश्लेषण प्रलंबित',
    healthy: 'निरोगी',
    moderateStress: 'मध्यम ताण',
    unhealthy: 'अस्वस्थ',
    inconclusive: 'अनिश्चित मूल्यमापन',
  },
};

export const FARM_TEXT: Partial<Record<Locale, {
  title: string;
  subtitle: string;
  searchPlaceholder: string;
  overviewTitle: string;
  totalFarms: string;
  totalFields: string;
  cultivatedArea: string;
  activeCrops: string;
  addNewFarm: string;
  registeredFarms: string;
  viewFarm: string;
  editFarm: string;
  addField: string;
  deleteFarm: string;
  boundariesTitle: string;
  boundariesMsg: string;
  dismiss: string;
  samplePreviewNote: string;
  signIn: string;
}>> = {
  en: {
    title: 'My Farm',
    subtitle: 'Your farms, fields and crop activities in one place.',
    searchPlaceholder: 'Search farms, fields or crops…',
    overviewTitle: 'Farm Overview Dashboard',
    totalFarms: 'Total Farms',
    totalFields: 'Total Fields',
    cultivatedArea: 'Cultivated Area',
    activeCrops: 'Active Crops',
    addNewFarm: 'Add New Farm',
    registeredFarms: 'Registered Farms',
    viewFarm: 'View Farm',
    editFarm: 'Edit Farm',
    addField: 'Add Field',
    deleteFarm: 'Delete Farm',
    boundariesTitle: 'Field Boundaries & Map',
    boundariesMsg: 'Open the interactive map below to draw, edit, and save real GeoJSON polygon boundaries.',
    dismiss: 'Dismiss',
    samplePreviewNote: 'Showing clearly labelled sample farms for UI preview — not real farmer records.',
    signIn: 'Sign In',
  },
  hi: {
    title: 'मेरा खेत',
    subtitle: 'आपके सभी खेत, भूखंड और फसल गतिविधियाँ एक जगह।',
    searchPlaceholder: 'खेत, भूखंड या फसल खोजें…',
    overviewTitle: 'फार्म अवलोकन डैशबोर्ड',
    totalFarms: 'कुल खेत',
    totalFields: 'कुल भूखंड',
    cultivatedArea: 'खेती का क्षेत्र',
    activeCrops: 'सक्रिय फसलें',
    addNewFarm: 'नया खेत जोड़ें',
    registeredFarms: 'पंजीकृत खेत',
    viewFarm: 'खेत देखें',
    editFarm: 'संपादित करें',
    addField: 'भूखंड जोड़ें',
    deleteFarm: 'खेत हटाएँ',
    boundariesTitle: 'खेत की सीमाएँ और मानचित्र',
    boundariesMsg: 'Open the interactive map below to draw, edit, and save real GeoJSON polygon boundaries.',
    dismiss: 'बंद करें',
    samplePreviewNote: 'UI पूर्वावलोकन के लिए नमूना खेत दिखाए जा रहे हैं — यह वास्तविक रिकॉर्ड नहीं हैं।',
    signIn: 'साइन इन करें',
  },
  mr: {
    title: 'माझे शेत',
    subtitle: 'तुमची सर्व शेते, प्लॉट आणि पीक नोंदी एकाच ठिकाणी.',
    searchPlaceholder: 'शेत, प्लॉट किंवा पीक शोधा…',
    overviewTitle: 'शेत आढावा डॅशबोर्ड',
    totalFarms: 'एकूण शेते',
    totalFields: 'एकूण प्लॉट',
    cultivatedArea: 'लागवडीचे क्षेत्र',
    activeCrops: 'सक्रिय पिके',
    addNewFarm: 'नवीन शेत जोडा',
    registeredFarms: 'नोंदणीकृत शेते',
    viewFarm: 'शेत पहा',
    editFarm: 'संपादित करा',
    addField: 'प्लॉट जोडा',
    deleteFarm: 'शेत हटवा',
    boundariesTitle: 'शेताच्या सीमा आणि नकाशा',
    boundariesMsg: 'Open the interactive map below to draw, edit, and save real GeoJSON polygon boundaries.',
    dismiss: 'बंद करा',
    samplePreviewNote: 'UI पूर्वावलोकनासाठी नमुना शेते दाखवत आहोत — ही खरी माहिती नाही.',
    signIn: 'साइन इन करा',
  },
};

export const ANALYSIS_TEXT: Partial<Record<Locale, {
  pageTitle: string;
  backToScan: string;
  reAnalyze: string;
  retry: string;
  visualHeading: string;
  pipelineHeading: string;
  contextHeading: string;
  viewReport: string;
  runningTitle: string;
  runningBody: string;
  failedTitle: string;
  cropStageLabel: string;
  farmFieldLabel: string;
  submittedLabel: string;
  plantingLabel: string;
  notLinked: string;
  notRecorded: string;
  assessmentHeading: string;
  techDetails: string;
}>> = {
  en: {
    pageTitle: 'AI Vision Analysis',
    backToScan: 'Back to Scan',
    reAnalyze: 'Re-analyze',
    retry: 'Retry',
    visualHeading: 'Visual Evidence & Comparison',
    pipelineHeading: 'Processing Pipeline',
    contextHeading: 'Scan & Field Context',
    viewReport: 'View Crop Health Report',
    runningTitle: 'Running AI Vision & Context Pipeline…',
    runningBody: 'Analyzing media with AgriVision computer vision, stress segmentation, and reasoning pipeline.',
    failedTitle: 'AI Analysis Failed',
    cropStageLabel: 'Crop / Growth Stage',
    farmFieldLabel: 'Farm / Field',
    submittedLabel: 'Submitted',
    plantingLabel: 'Planting Date',
    notLinked: 'Not linked',
    notRecorded: 'Not recorded',
    assessmentHeading: 'Crop Assessment & Findings',
    techDetails: 'Technical Details & Limitations',
  },
  hi: {
    pageTitle: 'AI विज़न विश्लेषण',
    backToScan: 'स्कैन पर वापस जाएँ',
    reAnalyze: 'फिर से विश्लेषण करें',
    retry: 'पुनः प्रयास करें',
    visualHeading: 'दृश्य प्रमाण और तुलना',
    pipelineHeading: 'प्रोसेसिंग चरण',
    contextHeading: 'स्कैन और खेत का संदर्भ',
    viewReport: 'फसल स्वास्थ्य रिपोर्ट देखें',
    runningTitle: 'AI विज़न और संदर्भ विश्लेषण चल रहा है…',
    runningBody: 'AgriVision कंप्यूटर विज़न और तनाव मास्क द्वारा फ़ोटो का विश्लेषण किया जा रहा है।',
    failedTitle: 'AI विश्लेषण विफल रहा',
    cropStageLabel: 'फसल / विकास चरण',
    farmFieldLabel: 'खेत / भूखंड',
    submittedLabel: 'जमा समय',
    plantingLabel: 'बुआई की तारीख',
    notLinked: 'जुड़ा नहीं है',
    notRecorded: 'दर्ज नहीं है',
    assessmentHeading: 'फसल मूल्यांकन और निष्कर्ष',
    techDetails: 'तकनीकी विवरण और सीमाएँ',
  },
  mr: {
    pageTitle: 'AI व्हिजन विश्लेषण',
    backToScan: 'स्कॅनवर परत जा',
    reAnalyze: 'पुन्हा विश्लेषण करा',
    retry: 'पुन्हा प्रयत्न करा',
    visualHeading: 'दृश्य पुरावा आणि तुलना',
    pipelineHeading: 'प्रक्रिया टप्पे',
    contextHeading: 'स्कॅन आणि शेताचा संदर्भ',
    viewReport: 'पीक आरोग्य अहवाल पहा',
    runningTitle: 'AI व्हिजन आणि संदर्भ विश्लेषण सुरू आहे…',
    runningBody: 'AgriVision कॉम्प्युटर व्हिजन आणि ताण मास्कद्वारे फोटोचे विश्लेषण सुरू आहे.',
    failedTitle: 'AI विश्लेषण अयशस्वी झाले',
    cropStageLabel: 'पीक / वाढीचा टप्पा',
    farmFieldLabel: 'शेत / प्लॉट',
    submittedLabel: 'नोंदणी वेळ',
    plantingLabel: 'लागवडीची तारीख',
    notLinked: 'जोडलेले नाही',
    notRecorded: 'नोंद नाही',
    assessmentHeading: 'पीक मूल्यमापन आणि निष्कर्ष',
    techDetails: 'तांत्रिक तपशील आणि मर्यादा',
  },
};

export const REPORTS_PAGE_TEXT: Partial<Record<Locale, {
  title: string;
  subtitle: string;
  totalReports: string;
  linkedToFarms: string;
  savedReports: string;
  previewSamples: string;
  searchPlaceholder: string;
  viewReport: string;
  unlinked: string;
  savedBadge: string;
  sampleBadge: string;
}>> = {
  en: {
    title: 'Reports',
    subtitle: 'View saved crop health reports linked to your scans.',
    totalReports: 'Total Reports',
    linkedToFarms: 'Linked to Farms',
    savedReports: 'Saved Reports',
    previewSamples: 'Preview Samples',
    searchPlaceholder: 'Search by crop, farm, field, note or scan ID…',
    viewReport: 'View Report',
    unlinked: 'Unlinked',
    savedBadge: 'Saved Report',
    sampleBadge: 'Sample Preview',
  },
  hi: {
    title: 'रिपोर्ट',
    subtitle: 'अपने स्कैन से जुड़ी सहेजी गई फसल स्वास्थ्य रिपोर्ट देखें।',
    totalReports: 'कुल रिपोर्ट',
    linkedToFarms: 'खेतों से जुड़ी',
    savedReports: 'सहेजी गई रिपोर्ट',
    previewSamples: 'नमूना पूर्वावलोकन',
    searchPlaceholder: 'फसल, खेत, भूखंड या स्कैन ID से खोजें…',
    viewReport: 'रिपोर्ट देखें',
    unlinked: 'जुड़ा नहीं',
    savedBadge: 'सहेजी गई रिपोर्ट',
    sampleBadge: 'नमूना पूर्वावलोकन',
  },
  mr: {
    title: 'अहवाल',
    subtitle: 'तुमच्या स्कॅनशी जोडलेले पीक आरोग्य अहवाल पहा.',
    totalReports: 'एकूण अहवाल',
    linkedToFarms: 'शेतांशी जोडलेले',
    savedReports: 'जतन केलेले अहवाल',
    previewSamples: 'नमुना पूर्वावलोकन',
    searchPlaceholder: 'पीक, शेत, प्लॉट किंवा स्कॅन ID ने शोधा…',
    viewReport: 'अहवाल पहा',
    unlinked: 'जोडलेले नाही',
    savedBadge: 'जतन केलेला अहवाल',
    sampleBadge: 'नमुना पूर्वावलोकन',
  },
};

export const SCAN_TEXT: Partial<Record<Locale, {
  liveTitle: string;
  autoOn: string;
  autoOff: string;
  cropDetailsOptional: string;
  cropType: string;
  farmField: string;
  linkAdditional: string;
  growthStage: string;
  observationNote: string;
  notePlaceholder: string;
  analyzeCta: string;
  savingRecord: string;
  recentScans: string;
  noScansTitle: string;
  noScansBody: string;
  tipsTitle: string;
  tip1: string;
  tip2: string;
  tip3: string;
  saved: string;
}>> = {
  en: {
    liveTitle: 'Live Vision Scanner',
    autoOn: 'Auto-Scan ON',
    autoOff: 'Auto-Scan OFF',
    cropDetailsOptional: 'Crop Details (Optional)',
    cropType: 'Crop Type',
    farmField: 'Farm / Field',
    linkAdditional: 'Link Additional Farms / Fields (Optional — 1 scan, multiple associations)',
    growthStage: 'Growth Stage',
    observationNote: 'Observation Note',
    notePlaceholder: 'Add a note (optional)…',
    analyzeCta: 'Analyze My Crop',
    savingRecord: 'Saving Scan Record…',
    recentScans: 'Recent Scans',
    noScansTitle: 'No scans saved yet',
    noScansBody: 'When you capture or upload crop media and press Analyze My Crop, your scan records will appear here.',
    tipsTitle: 'Tips for a Better Scan',
    tip1: 'Capture the affected area clearly.',
    tip2: 'Keep the crop in focus and steady.',
    tip3: 'Use good natural daylight.',
    saved: 'saved',
  },
  hi: {
    liveTitle: 'लाइव विज़न स्कैनर',
    autoOn: 'ऑटो-स्कैन चालू',
    autoOff: 'ऑटो-स्कैन बंद',
    cropDetailsOptional: 'फसल विवरण (वैकल्पिक)',
    cropType: 'फसल का प्रकार',
    farmField: 'खेत / भूखंड',
    linkAdditional: 'अतिरिक्त खेत / भूखंड जोड़ें (वैकल्पिक — 1 स्कैन, अनेक जुड़ाव)',
    growthStage: 'विकास चरण',
    observationNote: 'अवलोकन नोट',
    notePlaceholder: 'नोट जोड़ें (वैकल्पिक)…',
    analyzeCta: 'मेरी फसल का विश्लेषण करें',
    savingRecord: 'स्कैन सहेजा जा रहा है…',
    recentScans: 'हाल के स्कैन',
    noScansTitle: 'अभी कोई स्कैन सहेजा नहीं गया',
    noScansBody: 'जब आप फ़ोटो अपलोड करके विश्लेषण करेंगे, तो आपके स्कैन यहाँ दिखाई देंगे।',
    tipsTitle: 'बेहतर स्कैन के सुझाव',
    tip1: 'प्रभावित हिस्से की साफ़ फ़ोटो लें।',
    tip2: 'फ़सल पर स्थिर और स्पष्ट फ़ोकस रखें।',
    tip3: 'अच्छी प्राकृतिक रोशनी का उपयोग करें।',
    saved: 'सहेजे गए',
  },
  mr: {
    liveTitle: 'लाइव्ह व्हिजन स्कॅनर',
    autoOn: 'ऑटो-स्कॅन सुरू',
    autoOff: 'ऑटो-स्कॅन बंद',
    cropDetailsOptional: 'पीक तपशील (ऐच्छिक)',
    cropType: 'पिकाचा प्रकार',
    farmField: 'शेत / प्लॉट',
    linkAdditional: 'अतिरिक्त शेते / प्लॉट जोडा (ऐच्छिक — 1 स्कॅन, अनेक जोडण्या)',
    growthStage: 'वाढीचा टप्पा',
    observationNote: 'निरीक्षण नोंद',
    notePlaceholder: 'नोंद जोडा (ऐच्छिक)…',
    analyzeCta: 'माझ्या पिकाचे विश्लेषण करा',
    savingRecord: 'स्कॅन जतन होत आहे…',
    recentScans: 'अलीकडील स्कॅन',
    noScansTitle: 'अद्याप कोणतेही स्कॅन जतन नाही',
    noScansBody: 'तुम्ही फोटो अपलोड करून विश्लेषण केल्यानंतर तुमचे स्कॅन येथे दिसतील.',
    tipsTitle: 'चांगल्या स्कॅनसाठी टिप्स',
    tip1: 'प्रभावित भागाचा स्पष्ट फोटो काढा.',
    tip2: 'पिकावर स्थिर आणि स्पष्ट फोकस ठेवा.',
    tip3: 'चांगल्या नैसर्गिक प्रकाशात फोटो काढा.',
    saved: 'जतन',
  },
};

export const PROFILE_TEXT: Partial<Record<Locale, {
  farms: string;
  fields: string;
  totalArea: string;
  editProfile: string;
  farmPrefs: string;
  defaultFarm: string;
  primaryCrops: string;
  areaUnits: string;
  appLanguage: string;
  notifications: string;
  enabled: string;
  paused: string;
  cropAlerts: string;
  scanUpdates: string;
  weeklySummary: string;
  supportSecurity: string;
  helpCenter: string;
  contactSupport: string;
  privacyData: string;
  notSet: string;
  notSelected: string;
  acres: string;
  hectares: string;
}>> = {
  en: {
    farms: 'Farms',
    fields: 'Fields',
    totalArea: 'Total Area',
    editProfile: 'Edit Profile',
    farmPrefs: 'Farm Preferences',
    defaultFarm: 'Default Farm',
    primaryCrops: 'Primary Crops',
    areaUnits: 'Area Units',
    appLanguage: 'App & Language',
    notifications: 'Notifications',
    enabled: 'Enabled',
    paused: 'Paused',
    cropAlerts: 'Crop & Field Alerts',
    scanUpdates: 'Scan Status Updates',
    weeklySummary: 'Weekly Farm Summary',
    supportSecurity: 'Support & Security',
    helpCenter: 'Help Center & Guides',
    contactSupport: 'Contact Support',
    privacyData: 'Account, Data & Privacy',
    notSet: 'Not set',
    notSelected: 'Not selected',
    acres: 'Acres (Ac)',
    hectares: 'Hectares (Ha)',
  },
  hi: {
    farms: 'खेत',
    fields: 'भूखंड',
    totalArea: 'कुल क्षेत्र',
    editProfile: 'प्रोफ़ाइल संपादित करें',
    farmPrefs: 'फार्म प्राथमिकताएँ',
    defaultFarm: 'डिफ़ॉल्ट खेत',
    primaryCrops: 'मुख्य फसलें',
    areaUnits: 'क्षेत्र इकाई',
    appLanguage: 'ऐप और भाषा',
    notifications: 'सूचनाएँ',
    enabled: 'चालू',
    paused: 'बंद',
    cropAlerts: 'फसल और खेत अलर्ट',
    scanUpdates: 'स्कैन स्थिति अपडेट',
    weeklySummary: 'साप्ताहिक फार्म सारांश',
    supportSecurity: 'सहायता और सुरक्षा',
    helpCenter: 'सहायता केंद्र और गाइड',
    contactSupport: 'सहायता से संपर्क करें',
    privacyData: 'खाता, डेटा और गोपनीयता',
    notSet: 'सेट नहीं',
    notSelected: 'चयनित नहीं',
    acres: 'एकड़ (Ac)',
    hectares: 'हेक्टेयर (Ha)',
  },
  mr: {
    farms: 'शेते',
    fields: 'प्लॉट',
    totalArea: 'एकूण क्षेत्र',
    editProfile: 'प्रोफाइल संपादित करा',
    farmPrefs: 'शेत प्राधान्ये',
    defaultFarm: 'डिफॉल्ट शेत',
    primaryCrops: 'मुख्य पिके',
    areaUnits: 'क्षेत्र एकक',
    appLanguage: 'ॲप आणि भाषा',
    notifications: 'सूचना',
    enabled: 'सुरू',
    paused: 'बंद',
    cropAlerts: 'पीक आणि शेत सूचना',
    scanUpdates: 'स्कॅन स्थिती अद्यतने',
    weeklySummary: 'साप्ताहिक शेत आढावा',
    supportSecurity: 'मदत आणि सुरक्षा',
    helpCenter: 'मदत केंद्र आणि मार्गदर्शक',
    contactSupport: 'मदतीसाठी संपर्क',
    privacyData: 'खाते, डेटा आणि गोपनीयता',
    notSet: 'सेट नाही',
    notSelected: 'निवडलेले नाही',
    acres: 'एकर (Ac)',
    hectares: 'हेक्टर (Ha)',
  },
};

export const INSIGHTS_TEXT: Partial<Record<Locale, {
  headerTitle: string;
  unlinkedScan: string;
  alertsTitle: string;
  noAlerts: string;
}>> = {
  en: {
    headerTitle: 'Agricultural Intelligence',
    unlinkedScan: 'Unlinked Scan',
    alertsTitle: 'Alerts & Notifications',
    noAlerts: 'No active alerts reported.',
  },
  hi: {
    headerTitle: 'कृषि जानकारी केंद्र',
    unlinkedScan: 'असंबद्ध स्कैन',
    alertsTitle: 'अलर्ट और सूचनाएँ',
    noAlerts: 'कोई सक्रिय अलर्ट नहीं है।',
  },
  mr: {
    headerTitle: 'कृषी माहिती केंद्र',
    unlinkedScan: 'जोडलेले नाही',
    alertsTitle: 'इशारे आणि सूचना',
    noAlerts: 'कोणत्याही सक्रिय सूचना नाहीत.',
  },
};

const CROP_MAP: Partial<Record<Locale, Record<string, string>>> = {
  en: {},
  hi: {
    Wheat: 'गेहूँ',
    Rice: 'धान / चावल',
    Maize: 'मक्का',
    Corn: 'मक्का',
    Cotton: 'कपास',
    Soybean: 'सोयाबीन',
    Mustard: 'सरसों',
    Sugarcane: 'गन्ना',
    Tomato: 'टमाटर',
    Potato: 'आलू',
    Onion: 'प्याज',
    'Bell Pepper': 'शिमला मिर्च',
    Other: 'अन्य',
  },
  mr: {
    Wheat: 'गहू',
    Rice: 'भात / तांदूळ',
    Maize: 'मका',
    Corn: 'मका',
    Cotton: 'कापूस',
    Soybean: 'सोयाबीन',
    Mustard: 'मोहरी',
    Sugarcane: 'ऊस',
    Tomato: 'टोमॅटो',
    Potato: 'बटाटा',
    Onion: 'कांदा',
    'Bell Pepper': 'ढोबळी मिरची',
    Other: 'इतर',
  },
};

const STAGE_MAP: Partial<Record<Locale, Record<string, string>>> = {
  en: {},
  hi: {
    Seedling: 'अंकुरण',
    Vegetative: 'वानस्पतिक वृद्धि',
    Tillering: 'कल्ले निकलना',
    Flowering: 'फूल आना',
    'Fruiting / Grain Filling': 'फल / दाना बनना',
    Maturity: 'पकना',
    Harvest: 'कटाई',
  },
  mr: {
    Seedling: 'रोप अवस्था',
    Vegetative: 'वाढीची अवस्था',
    Tillering: 'फुटवे येणे',
    Flowering: 'फुलोरा',
    'Fruiting / Grain Filling': 'फळ / दाणे भरणे',
    Maturity: 'पक्वता',
    Harvest: 'कापणी',
  },
};

export function translateCrop(crop: string, locale: Locale): string {
  return CROP_MAP[locale]?.[crop] ?? EXTRA_UI[locale]?.crops?.[crop] ?? crop;
}

export function translateGrowthStage(stage: string, locale: Locale): string {
  return STAGE_MAP[locale]?.[stage] ?? EXTRA_UI[locale]?.stages?.[stage] ?? stage;
}

export function pickLocale<T>(dict: Partial<Record<Locale, T>> & { en: T }, locale: Locale): T {
  if (dict[locale]) return dict[locale]!;
  const extra = EXTRA_UI[locale];
  if (extra) {
    if (dict === (REPORT_TEXT as unknown)) return { ...dict.en, ...extra.report } as T;
    if (dict === (FARM_TEXT as unknown)) return { ...dict.en, ...extra.farm } as T;
    if (dict === (ANALYSIS_TEXT as unknown)) return { ...dict.en, ...extra.analysis } as T;
    if (dict === (REPORTS_PAGE_TEXT as unknown)) return { ...dict.en, ...extra.reportsPage } as T;
    if (dict === (SCAN_TEXT as unknown)) return { ...dict.en, ...extra.scan } as T;
    if (dict === (PROFILE_TEXT as unknown)) return { ...dict.en, ...extra.profile } as T;
    if (dict === (INSIGHTS_TEXT as unknown)) return { ...dict.en, ...extra.insights } as T;
  }
  return dict.en;
}

export function getInsightsAllText(locale: Locale) {
  const defaults = {
    headerTitle: 'Agricultural Intelligence',
    unlinkedScan: 'Unlinked Scan',
    alertsTitle: 'Alerts & Notifications',
    noAlerts: 'No active alerts reported.',
    cropSatTitle: 'Crop Health & Satellite Intelligence',
    envTitle: 'Environmental Intelligence • Weather & Soil',
    soilMoisture: 'Soil Moisture',
    temperature: 'Temperature',
    humidity: 'Humidity',
    rainfall: 'Rainfall',
    healthHistory: 'Crop Health History',
    riskTitle: 'Risk Intelligence',
    explainableAi: 'Explainable AI',
    recentReports: 'Recent Reports',
    addSoilData: '+ Add Soil Data',
    samplePreview: 'Sample Preview',
    notAssessed: 'Not Assessed',
    diseaseRisk: 'Foliage Disease Risk',
    pestRisk: 'Pest Infestation Risk',
    waterStress: 'Water / Moisture Stress',
    anomalies: 'Field Anomalies',
  };
  if (locale === 'hi') {
    return {
      ...defaults,
      headerTitle: 'कृषि जानकारी केंद्र',
      unlinkedScan: 'असंबद्ध स्कैन',
      alertsTitle: 'अलर्ट और सूचनाएँ',
      noAlerts: 'कोई सक्रिय अलर्ट नहीं है।',
      cropSatTitle: 'फसल स्वास्थ्य और सैटेलाइट जानकारी',
      envTitle: 'पर्यावरण जानकारी • मौसम और मिट्टी',
      soilMoisture: 'मिट्टी की नमी',
      temperature: 'तापमान',
      humidity: 'आर्द्रता',
      rainfall: 'वर्षा',
      healthHistory: 'फसल स्वास्थ्य इतिहास',
      riskTitle: 'जोखिम विश्लेषण',
      explainableAi: 'व्याख्यात्मक AI',
      recentReports: 'हाल की रिपोर्ट',
      addSoilData: '+ मिट्टी डेटा जोड़ें',
      samplePreview: 'नमूना पूर्वावलोकन',
      notAssessed: 'मूल्यांकित नहीं',
      diseaseRisk: 'पत्ती रोग जोखिम',
      pestRisk: 'कीट संक्रमण जोखिम',
      waterStress: 'जल / नमी तनाव',
      anomalies: 'खेत की असामान्यताएँ',
    };
  }
  if (locale === 'mr') {
    return {
      ...defaults,
      headerTitle: 'कृषी माहिती केंद्र',
      unlinkedScan: 'जोडलेले नाही',
      alertsTitle: 'इशारे आणि सूचना',
      noAlerts: 'कोणत्याही सक्रिय सूचना नाहीत.',
      cropSatTitle: 'पीक आरोग्य आणि उपग्रह माहिती',
      envTitle: 'पर्यावरण माहिती • हवामान आणि माती',
      soilMoisture: 'मातीतील ओलावा',
      temperature: 'तापमान',
      humidity: 'आर्द्रता',
      rainfall: 'पाऊस',
      healthHistory: 'पीक आरोग्य इतिहास',
      riskTitle: 'जोखीम विश्लेषण',
      explainableAi: 'स्पष्टीकरणात्मक AI',
      recentReports: 'अलीकडील अहवाल',
      addSoilData: '+ माती माहिती जोडा',
      samplePreview: 'नमुना पूर्वावलोकन',
      notAssessed: 'तपासलेले नाही',
      diseaseRisk: 'पानांवरील रोग जोखीम',
      pestRisk: 'कीड प्रादुर्भाव जोखीम',
      waterStress: 'पाणी / ओलावा ताण',
      anomalies: 'शेतातील अनियमितता',
    };
  }
  const extra = EXTRA_UI[locale]?.insights;
  if (extra) {
    return { ...defaults, ...extra };
  }
  return defaults;
}
