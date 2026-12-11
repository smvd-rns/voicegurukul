export type DonationThemeId = 'new_year' | 'diwali';

export const DEFAULT_DONATION_THEME_ID: DonationThemeId = 'new_year';

export interface DonationTheme {
  id: DonationThemeId;
  name: string;
  shortName: string;
  description: string;
  emoji: string;
  accentEmoji: string;
  swatches: [string, string, string];
  razorpayColor: string;
  heroImage:
    | { type: 'local'; src: string; alt: string }
    | { type: 'drive'; driveId: string; alt: string };
  copy: {
    loadingText: string;
    headerCampaignPill: string;
    heroBadge: string;
    heroIntro: string;
    heroHeadline: [string, string, string];
    heroSubtitle: string;
    heroCta: string;
    impactBadge: string;
    pillarsBadge: string;
    schemesNavLabel: string;
    formTitle: string;
    formSubtitle: string;
    floatingDonateLabel: string;
  };
  classes: {
    loadingBg: string;
    loadingGlow: string;
    loadingCard: string;
    loadingRing: string;
    loadingTitle: string;
    loadingBrandAccent: string;
    loadingSub: string;
    loadingText: string;
    pageBg: string;
    auraTop: string;
    auraMid: string;
    auraLow: string;
    header: string;
    logoBox: string;
    brandTitle: string;
    brandAccent: string;
    brandSub: string;
    headerPill: string;
    headerPillIcon: string;
    heroPrimaryBtn: string;
    heroSecondaryBtn: string;
    heroSecondaryBtnIcon: string;
    primaryBtn: string;
    secondaryBtn: string;
    secondaryBtnIcon: string;
    heroCard: string;
    foilBar: string;
    heroSphereTop: string;
    heroSphereBottom: string;
    heroBadge: string;
    heroLine: string;
    heroIntro: string;
    heroTitle: string;
    heroSubtitle: string;
    heroArtGlow: string;
    heroArtFrame: string;
    trustBorder: string;
    trustPillMobile: string;
    trustIcon: string;
    trustCard: string;
    trustIconBox: string;
    trustTitle: string;
    trustSub: string;
    videoSectionPill: string;
    videoHeading: string;
    videoHeadingAccent: string;
    videoFrame: string;
    impactCard: string;
    impactBadge: string;
    impactHeading: string;
    impactHeadingAccent: string;
    impactStatCard: string;
    impactStatNum: string;
    crisisSectionBg: string;
    crisisHeading: string;
    crisisNavBtn: string;
    crisisNavIcon: string;
    crisisNavPill: string;
    crisisBanner: string;
    crisisBannerIcon: string;
    crisisBannerHeading: string;
    crisisBannerNote: string;
    pillarsBadge: string;
    pillarsHeading: string;
    pillarsHeadingAccent: string;
    pillarCard: string;
    pillarTag: string;
    schemesSectionBg: string;
    schemesBadge: string;
    schemesBadgeIcon: string;
    schemesHeading: string;
    schemesHeadingAccent: string;
    schemeCardSelected: string;
    schemeCardDefault: string;
    schemeFeaturedBadge: string;
    schemeSelectedPill: string;
    schemePrice: string;
    schemeBtnSelected: string;
    schemeBtnDefault: string;
    schemesNavBtn: string;
    schemesNavIcon: string;
    schemesNavPill: string;
    matrixTriggerBtn: string;
    matrixTriggerIcon: string;
    formCard: string;
    formIcon: string;
    formHeading: string;
    formAmountLabel: string;
    formAmountPrefix: string;
    formAmountInput: string;
    formAmountPillActive: string;
    formAmountPillDefault: string;
    formInputFocus: string;
    formSubmitEnabled: string;
    formNotice: string;
    formDivider: string;
    formLockIcon: string;
    modalBorder: string;
    modalHeading: string;
    modalSubheading: string;
    modalBtn: string;
    matrixHeaderRow: string;
    matrixDivider: string;
    matrixRowHover: string;
    matrixAmountText: string;
    matrixHighlightRow: string;
    matrixHighlightText: string;
    matrixTopRow: string;
    floatingBtn: string;
    floatingBtnText: string;
    footerBg: string;
    footerGlowA: string;
    footerGlowB: string;
    footerBrandText: string;
    footerMutedText: string;
    footerHeading: string;
    footerLink: string;
    footerLinkArrow: string;
    footerCtaPill: string;
    footerIcon: string;
    footerDivider: string;
    footerCopyright: string;
  };
}

export const DONATION_THEMES: Record<DonationThemeId, DonationTheme> = {
  new_year: {
    id: 'new_year',
    name: 'New Year — Midnight Teal & Festive Gold',
    shortName: 'New Year Campaign',
    description:
      'Deep midnight teal hero with hanging fairy lights, subtle firework bursts, and warm champagne-gold typography.',
    emoji: '✦',
    accentEmoji: '✦',
    swatches: ['#083344', '#fcd34d', '#f0fdfa'],
    razorpayColor: '#083344',
    heroImage: {
      type: 'drive',
      driveId: '17v9u580mmpA701yRDGPImdgpdAkgzEGF',
      alt: 'Your Contribution can Transform Lives - VOICE Gurukul',
    },
    copy: {
      loadingText: 'Preparing the New Year Youth Awakening page...',
      headerCampaignPill: 'New Year • Higher Purpose',
      heroBadge: 'New Year • Leave the Darkness, Embrace Purpose',
      heroIntro: 'Your Contribution can',
      heroHeadline: ['Transform Lives', 'Build Leaders', 'Shape the Future'],
      heroSubtitle:
        '“While millions of young souls are trapped in the darkness of screen addiction, depression, and aimlessness, VOICE Gurukul illuminates their hearts with character and purpose based on timeless Bhagavad Gita wisdom.”',
      heroCta: 'Sponsor a Youth’s New Path',
      impactBadge: 'Proven Legacy • Empowering Youth Since 1995',
      pillarsBadge: 'The Proven Antidote',
      schemesNavLabel: '6 Sacred Schemes',
      formTitle: 'Support a Better, Happier & Devotional World',
      formSubtitle:
        'Your New Year offering empowers youth with values, prasadam distribution, mentorship, and purposeful living.',
      floatingDonateLabel: 'Donate Now',
    },
    classes: {
      loadingBg:
        'min-h-screen bg-gradient-to-br from-cyan-950 via-teal-950 to-slate-950 flex flex-col items-center justify-center px-4 relative overflow-hidden',
      loadingGlow:
        'absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-teal-500/20 rounded-full blur-3xl pointer-events-none',
      loadingCard:
        'relative bg-cyan-950/90 border border-amber-300/40 rounded-3xl px-8 py-9 shadow-2xl shadow-black/40 flex flex-col items-center text-center max-w-sm w-full overflow-hidden',
      loadingRing:
        'w-16 h-16 rounded-full border-[3px] border-teal-800 border-t-amber-300 border-r-teal-300 animate-spin',
      loadingTitle: 'font-lora font-bold text-lg text-white tracking-tight',
      loadingBrandAccent: 'text-amber-300',
      loadingSub: 'text-[10px] font-bold uppercase tracking-widest text-teal-200/80 mt-0.5',
      loadingText: 'mt-4 text-xs sm:text-sm text-amber-100/90 font-semibold',
      pageBg:
        'min-h-screen bg-slate-50 text-slate-800 font-sans selection:bg-amber-300 selection:text-cyan-950 relative overflow-x-hidden',
      auraTop:
        'absolute top-0 left-1/2 -translate-x-1/2 w-full max-w-7xl h-[600px] bg-gradient-to-b from-teal-200/40 via-amber-100/20 to-transparent blur-3xl pointer-events-none -z-10',
      auraMid:
        'absolute top-[800px] left-0 w-[500px] h-[500px] bg-teal-100/40 blur-[140px] pointer-events-none -z-10',
      auraLow:
        'absolute top-[1800px] right-0 w-[500px] h-[500px] bg-amber-100/35 blur-[140px] pointer-events-none -z-10',
      header:
        'border-b border-teal-900/20 bg-cyan-950/95 backdrop-blur-md sticky top-0 z-40 shadow-md',
      logoBox:
        'w-10 h-10 rounded-2xl bg-teal-900 flex items-center justify-center text-amber-300 shadow-md border border-amber-300/50',
      brandTitle:
        'font-bold text-base sm:text-xl tracking-tight text-white block leading-tight font-lora',
      brandAccent: 'text-amber-300',
      brandSub: 'text-[10px] text-teal-200 font-bold tracking-wider uppercase block',
      headerPill:
        'hidden sm:inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold bg-teal-900/80 border border-amber-300/40 text-amber-200 shadow-xs',
      headerPillIcon: 'w-3.5 h-3.5 text-amber-300',
      heroPrimaryBtn:
        'bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs sm:text-sm px-6 py-3 rounded-xl shadow-lg shadow-amber-500/25 hover:scale-[1.02] active:scale-95 transition-all border border-amber-200',
      heroSecondaryBtn:
        'w-full sm:w-auto flex items-center justify-center gap-1.5 text-xs sm:text-sm font-bold text-amber-100 hover:text-white px-4 py-2.5 sm:py-3 rounded-xl border border-teal-700 bg-teal-900/60 hover:bg-teal-900 shadow-xs transition-all',
      heroSecondaryBtnIcon: 'w-3.5 h-3.5 text-amber-300',
      primaryBtn:
        'bg-teal-900 hover:bg-teal-800 text-white font-black text-xs sm:text-sm px-5 py-2.5 rounded-xl shadow-md shadow-teal-950/20 hover:scale-[1.02] active:scale-95 transition-all border border-amber-400/50',
      secondaryBtn:
        'w-full sm:w-auto flex items-center justify-center gap-1.5 text-xs sm:text-sm font-bold text-teal-950 hover:text-cyan-950 px-4 py-2.5 sm:py-3 rounded-xl border border-teal-200 bg-white hover:bg-teal-50 shadow-xs transition-all',
      secondaryBtnIcon: 'w-3.5 h-3.5 text-teal-800',
      heroCard:
        'relative rounded-2xl sm:rounded-3xl lg:rounded-[32px] bg-gradient-to-br from-cyan-950 via-teal-950 to-slate-950 border-2 border-amber-300/40 shadow-[0_24px_60px_-15px_rgba(8,51,68,0.45)] px-4 pb-5 pt-10 sm:px-6 sm:pb-7 sm:pt-12 lg:px-8 lg:pb-8 lg:pt-14 overflow-hidden',
      foilBar:
        'absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-teal-700 via-amber-300 to-teal-700 z-20',
      heroSphereTop:
        'absolute -top-28 -left-28 w-72 h-72 rounded-full bg-teal-500/15 blur-3xl pointer-events-none',
      heroSphereBottom:
        'absolute -bottom-28 -right-28 w-80 h-80 rounded-full bg-amber-400/15 blur-3xl pointer-events-none',
      heroBadge:
        'inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-teal-900/80 border border-amber-300/45 text-amber-200 text-[10px] sm:text-xs font-black tracking-wide uppercase mb-2 sm:mb-2.5 shadow-2xs mx-auto',
      heroLine: 'w-8 sm:w-12 h-[1px] bg-amber-300/60 inline-block',
      heroIntro:
        'text-base sm:text-lg lg:text-xl font-lora italic text-amber-200 font-medium tracking-wide',
      heroTitle:
        'text-2xl sm:text-3xl md:text-4xl lg:text-[28px] xl:text-[34px] 2xl:text-[40px] font-bold text-white tracking-tight leading-[1.15] font-lora text-center drop-shadow-xs',
      heroSubtitle:
        'mt-2 sm:mt-2.5 text-xs text-slate-100/90 leading-relaxed max-w-md mx-auto font-normal italic text-center px-1',
      heroArtGlow:
        'absolute -inset-2 sm:-inset-2.5 bg-gradient-to-tr from-teal-400/25 via-amber-300/25 to-cyan-400/20 blur-xl rounded-2xl -z-10',
      heroArtFrame:
        'relative rounded-2xl overflow-hidden border-2 border-amber-300/75 shadow-2xl shadow-black/40 bg-slate-950 group w-full',
      trustBorder: 'border-teal-800/80',
      trustPillMobile:
        'inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-teal-900/70 border border-teal-700 text-[10px] font-bold text-amber-100 shadow-2xs',
      trustIcon: 'w-3.5 h-3.5 text-amber-300',
      trustCard:
        'p-2 sm:p-2.5 bg-teal-900/60 rounded-xl border border-teal-700/80 shadow-2xs flex items-center gap-2 min-w-0',
      trustIconBox:
        'w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-cyan-950 border border-amber-300/40 text-amber-300 flex items-center justify-center shrink-0',
      trustTitle: 'text-[10px] sm:text-[11px] font-black text-white leading-tight truncate',
      trustSub: 'text-[8px] sm:text-[9px] text-teal-200 font-semibold leading-tight mt-0.5 truncate',
      videoSectionPill:
        'inline-flex items-center gap-1.5 px-3 py-1 sm:px-4 sm:py-1.5 rounded-full bg-teal-50 border border-teal-200 text-teal-950 text-[10px] sm:text-xs font-black uppercase tracking-wider shadow-xs',
      videoHeading:
        'text-xl sm:text-3xl md:text-4xl font-bold text-cyan-950 tracking-tight leading-snug font-lora px-2 sm:px-0',
      videoHeadingAccent:
        'block mt-1 sm:mt-2 text-base sm:text-2xl md:text-3xl font-semibold italic text-amber-600 font-lora',
      videoFrame:
        'relative rounded-2xl sm:rounded-3xl p-1.5 sm:p-3 bg-white border border-teal-200 shadow-xl shadow-cyan-950/10 max-w-3xl mx-auto group',
      impactCard:
        'mt-12 sm:mt-16 bg-white border border-teal-200 rounded-3xl p-6 sm:p-8 lg:p-10 max-w-5xl mx-auto shadow-xl shadow-cyan-950/10 relative overflow-hidden',
      impactBadge:
        'inline-flex items-center gap-2 bg-teal-50 border border-teal-200 text-teal-950 text-xs sm:text-sm font-black uppercase tracking-widest px-4 py-1.5 rounded-full shadow-2xs mb-3',
      impactHeading:
        'text-2xl sm:text-3xl md:text-4xl lg:text-5xl font-bold text-cyan-950 font-lora tracking-tight leading-tight',
      impactHeadingAccent: 'text-amber-600 italic font-semibold',
      impactStatCard:
        'p-3.5 bg-teal-50/40 rounded-2xl border border-teal-200/80 shadow-2xs hover:border-amber-500 hover:shadow-md transition-all',
      impactStatNum: 'text-2xl sm:text-3xl font-bold text-teal-900 font-lora',
      crisisSectionBg:
        'py-10 sm:py-20 md:py-24 bg-teal-50/50 border-y border-teal-200/80 relative',
      crisisHeading:
        'text-xl sm:text-3xl md:text-5xl font-bold text-cyan-950 tracking-tight leading-snug font-lora px-2 sm:px-0',
      crisisNavBtn:
        'w-10 h-10 rounded-full bg-white border border-teal-200 shadow-md text-teal-900 flex items-center justify-center hover:bg-teal-50 active:scale-95 transition-all cursor-pointer',
      crisisNavIcon: 'w-5 h-5 text-teal-900',
      crisisNavPill:
        'text-xs font-black text-teal-950 bg-white border border-teal-200 px-3.5 py-1.5 rounded-full shadow-2xs',
      crisisBanner:
        'mt-8 sm:mt-12 text-center p-5 sm:p-8 rounded-2xl sm:rounded-3xl bg-white border border-teal-200 max-w-3xl mx-auto shadow-xl shadow-cyan-950/10 relative overflow-hidden',
      crisisBannerIcon:
        'w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-teal-50 border border-teal-200 text-teal-900 flex items-center justify-center mx-auto mb-3 shadow-2xs',
      crisisBannerHeading:
        'text-base sm:text-2xl font-bold text-cyan-950 font-lora leading-snug max-w-xl mx-auto',
      crisisBannerNote:
        'mt-3 text-[11px] font-semibold text-slate-600 flex items-center justify-center gap-1.5',
      pillarsBadge:
        'inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-teal-50 border border-teal-200 text-teal-950 text-[10px] sm:text-xs font-black uppercase tracking-wider mb-2.5 sm:mb-3.5 shadow-2xs',
      pillarsHeading:
        'text-xl sm:text-3xl md:text-5xl font-bold text-cyan-950 tracking-tight leading-snug font-lora px-2 sm:px-0',
      pillarsHeadingAccent: 'block sm:inline mt-1 sm:mt-0 text-amber-600 italic font-semibold',
      pillarCard:
        'group relative flex flex-col justify-between rounded-3xl bg-white border border-teal-200/80 hover:border-amber-500 shadow-md hover:shadow-xl transition-all duration-300 hover:-translate-y-1 overflow-hidden h-full cursor-pointer',
      pillarTag: 'text-[11px] font-bold text-amber-200 uppercase tracking-wider drop-shadow-md',
      schemesSectionBg:
        'py-10 sm:py-20 md:py-24 bg-teal-50/40 border-t border-teal-200/80',
      schemesBadge:
        'inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-white border border-teal-200 text-teal-950 text-[10px] sm:text-xs font-black uppercase tracking-wider mb-2.5 sm:mb-3.5 shadow-2xs',
      schemesBadgeIcon: 'w-3.5 h-3.5 text-amber-600 shrink-0',
      schemesHeading:
        'text-xl sm:text-3xl md:text-5xl font-bold text-cyan-950 tracking-tight leading-snug font-lora px-2 sm:px-0',
      schemesHeadingAccent: 'block sm:inline mt-1 sm:mt-0 text-amber-600 italic font-semibold',
      schemeCardSelected:
        'bg-white border-teal-900 shadow-2xl shadow-cyan-950/15 scale-[1.02] ring-4 ring-amber-400/35',
      schemeCardDefault:
        'bg-white hover:bg-teal-50/30 border-teal-200/80 hover:border-teal-400 shadow-md',
      schemeFeaturedBadge:
        'absolute -top-3.5 right-6 bg-cyan-950 text-amber-300 font-black text-[10px] tracking-wider uppercase px-3.5 py-1 rounded-full shadow-lg border border-amber-400/70 z-20 flex items-center gap-1',
      schemeSelectedPill:
        'flex items-center gap-1 text-[11px] font-bold text-teal-950 bg-teal-50 px-2 py-0.5 rounded-full border border-teal-200',
      schemePrice: 'text-2xl sm:text-3xl font-black text-teal-950 mt-1 mb-4',
      schemeBtnSelected:
        'bg-teal-900 text-white shadow-md shadow-cyan-950/20 border-amber-400/60',
      schemeBtnDefault:
        'bg-teal-50 hover:bg-teal-100 text-teal-950 border-teal-200',
      schemesNavBtn:
        'w-10 h-10 rounded-full bg-white border border-teal-200 shadow-md text-teal-900 flex items-center justify-center hover:bg-teal-50 active:scale-95 transition-all cursor-pointer',
      schemesNavIcon: 'w-5 h-5 text-teal-900',
      schemesNavPill:
        'text-xs font-black text-teal-950 bg-white border border-teal-200 px-3.5 py-1.5 rounded-full shadow-2xs',
      matrixTriggerBtn:
        'inline-flex items-center gap-2 text-xs font-bold text-teal-950 hover:text-cyan-950 bg-white hover:bg-teal-50 border border-teal-200 px-5 py-2.5 rounded-xl shadow-xs transition-all',
      matrixTriggerIcon: 'w-4 h-4 text-amber-600',
      formCard:
        'max-w-2xl mx-auto bg-white border border-teal-200 rounded-2xl sm:rounded-3xl p-4 sm:p-8 md:p-10 shadow-xl shadow-cyan-950/10 scroll-mt-8 relative overflow-hidden',
      formIcon:
        'w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-teal-50 border border-teal-200 text-teal-900 flex items-center justify-center mx-auto mb-2.5 shadow-2xs',
      formHeading: 'text-xl sm:text-2xl font-bold text-cyan-950 font-lora leading-tight',
      formAmountLabel:
        'block text-[11px] sm:text-xs font-bold text-cyan-950 uppercase tracking-wider mb-1.5',
      formAmountPrefix:
        'absolute left-3.5 top-1/2 -translate-y-1/2 text-lg sm:text-xl font-black text-teal-900',
      formAmountInput:
        'w-full pl-8 pr-3.5 py-3 sm:py-3.5 bg-teal-50/40 border-2 border-teal-200 focus:border-teal-900 focus:bg-white rounded-xl text-base sm:text-lg font-black text-cyan-950 outline-none transition-all shadow-inner',
      formAmountPillActive:
        'bg-teal-900 text-amber-200 border-teal-900 shadow-sm',
      formAmountPillDefault:
        'bg-white hover:bg-teal-50 text-slate-700 border-teal-200',
      formInputFocus: 'focus:border-teal-800',
      formSubmitEnabled:
        'bg-teal-900 hover:bg-teal-800 text-white shadow-cyan-950/25 hover:scale-[1.01] active:scale-98 border-amber-400/50 cursor-pointer',
      formNotice: 'text-center text-[11px] sm:text-xs text-teal-950 font-semibold pt-0.5',
      formDivider:
        'pt-3.5 border-t border-teal-100 flex items-center justify-center gap-8 sm:gap-14 text-center text-[11px] text-slate-600 font-semibold',
      formLockIcon: 'w-4 h-4 text-teal-800 shrink-0',
      modalBorder: 'border-2 border-teal-200',
      modalHeading: 'text-2xl font-bold text-cyan-950 font-lora',
      modalSubheading: 'text-sm text-amber-700 font-bold mt-1',
      modalBtn:
        'mt-6 w-full py-3 rounded-xl bg-teal-900 hover:bg-teal-800 text-white font-black text-xs uppercase tracking-wider shadow-md transition-all border border-amber-400/50',
      matrixHeaderRow: 'border-b-2 border-teal-200 bg-teal-50 text-cyan-950 font-black',
      matrixDivider: 'divide-y divide-teal-100',
      matrixRowHover: 'hover:bg-teal-50/40',
      matrixAmountText: 'py-3 px-3 font-bold text-teal-900',
      matrixHighlightRow: 'bg-teal-50 border-y border-teal-200',
      matrixHighlightText: 'py-3.5 px-3 font-black text-cyan-950',
      matrixTopRow: 'bg-amber-50',
      floatingBtn:
        'group relative flex items-center gap-3 px-5 py-3.5 rounded-full bg-cyan-950 hover:bg-teal-900 text-white font-black shadow-[0_12px_28px_-6px_rgba(8,51,68,0.45)] border-2 border-amber-300/80 hover:scale-105 active:scale-95 transition-all duration-300 cursor-pointer overflow-hidden ring-2 ring-teal-900/20',
      floatingBtnText: 'text-xs sm:text-sm font-black uppercase tracking-wider text-amber-200',
      footerBg:
        'relative bg-cyan-950 text-teal-100 border-t-2 border-amber-400/60 overflow-hidden',
      footerGlowA:
        'absolute top-0 left-1/4 w-96 h-96 bg-teal-500/15 rounded-full blur-3xl pointer-events-none',
      footerGlowB:
        'absolute bottom-0 right-1/4 w-96 h-96 bg-amber-400/10 rounded-full blur-3xl pointer-events-none',
      footerBrandText:
        'text-2xl font-bold text-amber-200 font-lora tracking-tight group-hover:text-amber-100 transition-colors',
      footerMutedText: 'text-xs text-teal-100/80 leading-relaxed font-normal',
      footerHeading:
        'text-xs font-black uppercase text-amber-300 tracking-wider mb-4 font-serif flex items-center gap-1.5',
      footerLink:
        'text-teal-100/80 hover:text-amber-200 hover:translate-x-1 transition-all inline-flex items-center gap-1 group',
      footerLinkArrow:
        'w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity text-amber-300',
      footerCtaPill:
        'text-amber-200 hover:text-amber-100 font-bold transition-colors inline-flex items-center gap-1.5 bg-teal-900/80 hover:bg-teal-900 border border-amber-300/40 px-3 py-1.5 rounded-lg',
      footerIcon: 'w-4 h-4 text-amber-300 shrink-0',
      footerDivider:
        'pt-8 border-t border-teal-800/80 flex items-center justify-center text-xs text-teal-200/70 text-center',
      footerCopyright: 'text-teal-200/70',
    },
  },

  diwali: {
    id: 'diwali',
    name: 'Diwali — Light Over Darkness',
    shortName: 'Diwali Campaign',
    description:
      'Classic warm saffron, golden amber, and regal Vedic maroon palette celebrating the Festival of Lights.',
    emoji: '🪔',
    accentEmoji: '🪔',
    swatches: ['#701605', '#f59e0b', '#fff5e3'],
    razorpayColor: '#d97706',
    heroImage: {
      type: 'drive',
      driveId: '17v9u580mmpA701yRDGPImdgpdAkgzEGF',
      alt: 'Your Contribution can Transform Lives - VOICE Gurukul',
    },
    copy: {
      loadingText: 'Lighting the auspicious lamp...',
      headerCampaignPill: 'Auspicious Diwali Campaign',
      heroBadge: 'Light Over Darkness • Diwali Youth Awakening',
      heroIntro: 'Your Contribution can',
      heroHeadline: ['Transform Lives', 'Build Leaders', 'Shape the Future'],
      heroSubtitle:
        '“While millions of young souls are trapped in the darkness of screen addiction, depression, and aimlessness, VOICE Gurukul illuminates their hearts with character and purpose based on timeless Bhagavad Gita wisdom.”',
      heroCta: 'Light a Life — Contribute Now',
      impactBadge: 'Proven Legacy • Empowering Youth Since 1995',
      pillarsBadge: 'The Proven Antidote',
      schemesNavLabel: '6 Sacred Schemes',
      formTitle: 'Complete Your Sacred Offering',
      formSubtitle:
        'Every rupee is dedicated to nurturing values, prasadam distribution, and youth character education.',
      floatingDonateLabel: 'Donate Now',
    },
    classes: {
      loadingBg:
        'min-h-screen bg-[#fff9ee] flex flex-col items-center justify-center px-4 relative overflow-hidden',
      loadingGlow:
        'absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-amber-300/30 rounded-full blur-3xl pointer-events-none',
      loadingCard:
        'relative bg-white border-2 border-amber-300 rounded-3xl px-8 py-9 shadow-xl shadow-amber-900/15 flex flex-col items-center text-center max-w-sm w-full overflow-hidden',
      loadingRing:
        'w-16 h-16 rounded-full border-[3px] border-amber-200 border-t-amber-600 border-r-orange-500 animate-spin',
      loadingTitle: 'font-serif font-black text-lg text-[#4a1c0d] tracking-tight',
      loadingBrandAccent: 'text-amber-600',
      loadingSub: 'text-[10px] font-bold uppercase tracking-widest text-amber-800/80 mt-0.5',
      loadingText: 'mt-4 text-xs sm:text-sm text-amber-900 font-semibold',
      pageBg:
        'min-h-screen bg-[#fffdf7] text-slate-800 font-sans selection:bg-amber-400 selection:text-amber-950 relative overflow-x-hidden',
      auraTop:
        'absolute top-0 left-1/2 -translate-x-1/2 w-full max-w-7xl h-[650px] bg-gradient-to-b from-amber-300/30 via-yellow-200/20 to-transparent blur-3xl pointer-events-none -z-10',
      auraMid:
        'absolute top-[800px] left-0 w-[550px] h-[550px] bg-orange-200/25 blur-[140px] pointer-events-none -z-10',
      auraLow:
        'absolute top-[1800px] right-0 w-[550px] h-[550px] bg-yellow-200/30 blur-[140px] pointer-events-none -z-10',
      header:
        'border-b border-amber-200/80 bg-white/90 backdrop-blur-md sticky top-0 z-40 shadow-xs',
      logoBox:
        'w-10 h-10 rounded-2xl bg-gradient-to-tr from-amber-500 via-amber-400 to-yellow-400 flex items-center justify-center text-amber-950 shadow-md shadow-amber-500/20 border border-amber-300',
      brandTitle:
        'font-black text-base sm:text-xl tracking-tight text-[#4a1c0d] block leading-tight font-serif',
      brandAccent: 'text-amber-600',
      brandSub: 'text-[10px] text-amber-800 font-bold tracking-wider uppercase block',
      headerPill:
        'hidden sm:inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold bg-amber-50 border border-amber-300 text-amber-900 shadow-xs',
      headerPillIcon: 'w-3.5 h-3.5 text-amber-600',
      primaryBtn:
        'bg-gradient-to-r from-amber-500 via-amber-400 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-amber-950 font-black text-xs sm:text-sm px-5 py-2.5 rounded-xl shadow-md shadow-amber-500/25 hover:scale-105 active:scale-95 transition-all border border-amber-300',
      heroPrimaryBtn:
        'bg-gradient-to-r from-amber-500 via-amber-400 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-amber-950 font-black text-xs sm:text-sm px-6 py-3 rounded-xl shadow-lg shadow-amber-500/25 hover:scale-105 active:scale-95 transition-all border border-amber-300',
      heroSecondaryBtn:
        'w-full sm:w-auto flex items-center justify-center gap-1.5 text-xs sm:text-sm font-bold text-amber-900 hover:text-amber-950 px-4 py-2.5 sm:py-3 rounded-xl border border-amber-300 bg-white/90 hover:bg-white shadow-xs transition-all',
      heroSecondaryBtnIcon: 'w-3.5 h-3.5 text-amber-700',
      secondaryBtn:
        'w-full sm:w-auto flex items-center justify-center gap-1.5 text-xs sm:text-sm font-bold text-amber-900 hover:text-amber-950 px-4 py-2.5 sm:py-3 rounded-xl border border-amber-300 bg-white/90 hover:bg-white shadow-xs transition-all',
      secondaryBtnIcon: 'w-3.5 h-3.5 text-amber-700',
      heroCard:
        'relative rounded-2xl sm:rounded-3xl lg:rounded-[32px] bg-gradient-to-br from-[#ffffff] via-[#fffbf3] to-[#fff5e3] border-2 border-amber-300 shadow-[0_20px_50px_-15px_rgba(180,83,9,0.15)] p-4 sm:p-6 lg:p-6 xl:p-8 overflow-hidden ring-1 ring-amber-400/20',
      foilBar:
        'absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-amber-400 via-yellow-300 to-orange-500 z-20',
      heroSphereTop:
        'absolute -top-28 -left-28 w-64 h-64 rounded-full bg-amber-300/20 blur-3xl pointer-events-none',
      heroSphereBottom:
        'absolute -bottom-28 -right-28 w-80 h-80 rounded-full bg-orange-300/18 blur-3xl pointer-events-none',
      heroBadge:
        'inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-gradient-to-r from-amber-100 via-yellow-100 to-orange-100 border border-amber-300/90 text-amber-950 text-[10px] sm:text-xs font-black tracking-wide uppercase mb-2 sm:mb-2.5 shadow-xs mx-auto',
      heroLine: 'w-8 sm:w-12 h-[1px] bg-amber-400/80 inline-block',
      heroIntro:
        'text-base sm:text-lg lg:text-xl font-serif italic text-amber-900 font-bold tracking-wide',
      heroTitle:
        'text-2xl sm:text-3xl md:text-4xl lg:text-[28px] xl:text-[34px] 2xl:text-[40px] font-black text-[#701605] tracking-tight leading-[1.08] font-serif text-center',
      heroSubtitle:
        'mt-2 sm:mt-2.5 text-xs text-slate-700/90 leading-relaxed max-w-md mx-auto font-normal italic text-center px-1',
      heroArtGlow:
        'absolute -inset-2 sm:-inset-2.5 bg-gradient-to-tr from-amber-400/30 via-yellow-300/35 to-orange-400/25 blur-xl rounded-2xl -z-10',
      heroArtFrame:
        'relative rounded-2xl overflow-hidden border-2 border-amber-300 shadow-xl shadow-amber-950/15 bg-amber-950 group w-full',
      trustBorder: 'border-amber-200/70',
      trustPillMobile:
        'inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/95 border border-amber-300 text-[10px] font-bold text-[#44180b] shadow-2xs',
      trustIcon: 'w-3.5 h-3.5 text-amber-700',
      trustCard:
        'p-2 sm:p-2.5 bg-white/90 rounded-xl border border-amber-200/80 shadow-xs flex items-center gap-2 min-w-0',
      trustIconBox:
        'w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-amber-100 border border-amber-300 text-amber-800 flex items-center justify-center shrink-0',
      trustTitle: 'text-[10px] sm:text-[11px] font-black text-[#44180b] leading-tight truncate',
      trustSub: 'text-[8px] sm:text-[9px] text-slate-500 font-semibold leading-tight mt-0.5 truncate',
      videoSectionPill:
        'inline-flex items-center gap-1.5 px-3 py-1 sm:px-4 sm:py-1.5 rounded-full bg-gradient-to-r from-red-100 via-amber-100 to-yellow-100 border border-amber-300 text-amber-950 text-[10px] sm:text-xs font-black uppercase tracking-wider shadow-xs',
      videoHeading:
        'text-xl sm:text-3xl md:text-4xl font-black text-[#44180b] tracking-tight leading-snug font-serif px-2 sm:px-0',
      videoHeadingAccent:
        'block mt-1 sm:mt-2 text-base sm:text-2xl md:text-3xl font-bold bg-gradient-to-r from-red-700 via-amber-600 to-orange-600 bg-clip-text text-transparent',
      videoFrame:
        'relative rounded-2xl sm:rounded-3xl p-1.5 sm:p-3 bg-gradient-to-b from-white via-amber-50/50 to-amber-100/40 border border-amber-300/90 shadow-xl shadow-amber-900/10 max-w-3xl mx-auto group ring-1 ring-amber-400/20',
      impactCard:
        'mt-12 sm:mt-16 bg-gradient-to-br from-white via-[#fffcf4] to-[#fff6e6] border-2 border-amber-300 rounded-3xl p-6 sm:p-8 lg:p-10 max-w-5xl mx-auto shadow-xl shadow-amber-900/10 relative overflow-hidden',
      impactBadge:
        'inline-flex items-center gap-2 bg-gradient-to-r from-amber-100 to-orange-100 border border-amber-300 text-amber-950 text-xs sm:text-sm font-black uppercase tracking-widest px-4 py-1.5 rounded-full shadow-xs mb-3',
      impactHeading:
        'text-2xl sm:text-3xl md:text-4xl lg:text-5xl font-black text-[#3d1408] font-serif tracking-tight leading-tight',
      impactHeadingAccent:
        'bg-gradient-to-r from-amber-700 via-amber-600 to-orange-600 bg-clip-text text-transparent',
      impactStatCard:
        'p-3.5 bg-white rounded-2xl border border-amber-200 shadow-xs hover:border-amber-400 hover:shadow-md transition-all',
      impactStatNum: 'text-2xl sm:text-3xl font-black text-amber-600 font-serif',
      crisisSectionBg:
        'py-10 sm:py-20 md:py-24 bg-gradient-to-b from-[#fff6e6] via-[#fff1db] to-[#fff8eb] border-y-2 border-amber-200 relative',
      crisisHeading:
        'text-xl sm:text-3xl md:text-5xl font-black text-[#421307] tracking-tight leading-snug font-serif px-2 sm:px-0',
      crisisNavBtn:
        'w-10 h-10 rounded-full bg-white border-2 border-amber-300 shadow-md text-amber-900 flex items-center justify-center hover:bg-amber-50 active:scale-95 transition-all cursor-pointer',
      crisisNavIcon: 'w-5 h-5 text-amber-800',
      crisisNavPill:
        'text-xs font-black text-amber-950 bg-amber-100/90 border border-amber-300 px-3.5 py-1.5 rounded-full shadow-2xs',
      crisisBanner:
        'mt-8 sm:mt-12 text-center p-5 sm:p-8 rounded-2xl sm:rounded-3xl bg-gradient-to-br from-white via-[#fffdf9] to-[#fff6e6] border-2 border-amber-300/90 max-w-3xl mx-auto shadow-xl shadow-amber-900/10 relative overflow-hidden ring-1 ring-amber-400/20',
      crisisBannerIcon:
        'w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-gradient-to-br from-amber-100 to-orange-100 border border-amber-300 text-amber-800 flex items-center justify-center mx-auto mb-3 shadow-xs',
      crisisBannerHeading:
        'text-base sm:text-2xl font-black text-[#44180b] font-serif leading-snug max-w-xl mx-auto',
      crisisBannerNote:
        'mt-3 text-[11px] font-semibold text-amber-900/70 flex items-center justify-center gap-1.5',
      pillarsBadge:
        'inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-amber-100/90 border border-amber-300 text-amber-950 text-[10px] sm:text-xs font-black uppercase tracking-wider mb-2.5 sm:mb-3.5 shadow-2xs',
      pillarsHeading:
        'text-xl sm:text-3xl md:text-5xl font-black text-[#3d1408] tracking-tight leading-snug font-serif px-2 sm:px-0',
      pillarsHeadingAccent:
        'block sm:inline mt-1 sm:mt-0 bg-gradient-to-r from-amber-700 via-amber-600 to-orange-600 bg-clip-text text-transparent',
      pillarCard:
        'group relative flex flex-col justify-between rounded-3xl bg-white border-2 border-amber-200/90 hover:border-amber-400 shadow-md hover:shadow-xl transition-all duration-300 hover:-translate-y-1 overflow-hidden h-full ring-1 ring-amber-400/10 cursor-pointer',
      pillarTag: 'text-[11px] font-bold text-amber-200 uppercase tracking-wider drop-shadow-md',
      schemesSectionBg:
        'py-10 sm:py-20 md:py-24 bg-gradient-to-b from-[#fffaf0] via-[#fff4dc] to-[#fffdf7] border-t-2 border-amber-300',
      schemesBadge:
        'inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-amber-100/90 border border-amber-300 text-amber-950 text-[10px] sm:text-xs font-black uppercase tracking-wider mb-2.5 sm:mb-3.5 shadow-2xs',
      schemesBadgeIcon: 'w-3.5 h-3.5 text-amber-600 shrink-0',
      schemesHeading:
        'text-xl sm:text-3xl md:text-5xl font-black text-[#401509] tracking-tight leading-snug font-serif px-2 sm:px-0',
      schemesHeadingAccent:
        'block sm:inline mt-1 sm:mt-0 bg-gradient-to-r from-amber-700 via-amber-600 to-orange-600 bg-clip-text text-transparent',
      schemeCardSelected:
        'bg-white border-amber-500 shadow-2xl shadow-amber-500/25 scale-[1.02] ring-4 ring-amber-300/40',
      schemeCardDefault:
        'bg-white hover:bg-amber-50/50 border-amber-200 hover:border-amber-400 shadow-md',
      schemeFeaturedBadge:
        'absolute -top-3.5 right-6 bg-gradient-to-r from-amber-500 via-amber-400 to-orange-500 text-amber-950 font-black text-[10px] tracking-wider uppercase px-3.5 py-1 rounded-full shadow-lg border-2 border-amber-200 z-20 flex items-center gap-1',
      schemeSelectedPill:
        'flex items-center gap-1 text-[11px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full border border-amber-300',
      schemePrice: 'text-2xl sm:text-3xl font-black text-amber-700 mt-1 mb-4',
      schemeBtnSelected:
        'bg-gradient-to-r from-amber-500 via-amber-400 to-orange-500 text-amber-950 shadow-md shadow-amber-500/30 border-amber-400',
      schemeBtnDefault: 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300',
      schemesNavBtn:
        'w-10 h-10 rounded-full bg-white border-2 border-amber-300 shadow-md text-amber-900 flex items-center justify-center hover:bg-amber-50 active:scale-95 transition-all cursor-pointer',
      schemesNavIcon: 'w-5 h-5 text-amber-800',
      schemesNavPill:
        'text-xs font-black text-amber-950 bg-amber-100/90 border border-amber-300 px-3.5 py-1.5 rounded-full shadow-2xs',
      matrixTriggerBtn:
        'inline-flex items-center gap-2 text-xs font-bold text-amber-900 hover:text-amber-950 bg-white hover:bg-amber-50 border-2 border-amber-300 px-5 py-2.5 rounded-xl shadow-xs transition-all',
      matrixTriggerIcon: 'w-4 h-4 text-amber-600',
      formCard:
        'max-w-2xl mx-auto bg-gradient-to-b from-white via-[#fffdf9] to-[#fffaf2] border-2 border-amber-300/90 rounded-2xl sm:rounded-3xl p-4 sm:p-8 md:p-10 shadow-xl shadow-amber-900/10 scroll-mt-8 relative overflow-hidden ring-1 ring-amber-400/20',
      formIcon:
        'w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-gradient-to-br from-amber-100 to-orange-100 border border-amber-300 text-amber-700 flex items-center justify-center mx-auto mb-2.5 shadow-2xs',
      formHeading: 'text-xl sm:text-2xl font-black text-[#44180b] font-serif leading-tight',
      formAmountLabel:
        'block text-[11px] sm:text-xs font-bold text-amber-950 uppercase tracking-wider mb-1.5',
      formAmountPrefix:
        'absolute left-3.5 top-1/2 -translate-y-1/2 text-lg sm:text-xl font-black text-amber-700',
      formAmountInput:
        'w-full pl-8 pr-3.5 py-3 sm:py-3.5 bg-amber-50/50 border-2 border-amber-300 focus:border-amber-500 focus:bg-white rounded-xl text-base sm:text-lg font-black text-amber-950 outline-none transition-all shadow-inner',
      formAmountPillActive:
        'bg-gradient-to-r from-amber-500 to-orange-500 text-amber-950 border-amber-400 shadow-sm',
      formAmountPillDefault:
        'bg-white hover:bg-amber-50/80 text-slate-700 border-amber-200/90',
      formInputFocus: 'focus:border-amber-500',
      formSubmitEnabled:
        'bg-gradient-to-r from-amber-500 via-amber-400 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-amber-950 shadow-amber-500/30 hover:scale-[1.01] active:scale-98 border-amber-400 cursor-pointer',
      formNotice: 'text-center text-[11px] sm:text-xs text-amber-900 font-semibold pt-0.5',
      formDivider:
        'pt-3.5 border-t border-amber-200/60 flex items-center justify-center gap-8 sm:gap-14 text-center text-[11px] text-slate-600 font-semibold',
      formLockIcon: 'w-4 h-4 text-amber-600 shrink-0',
      modalBorder: 'border-2 border-amber-400',
      modalHeading: 'text-2xl font-black text-[#421307] font-serif',
      modalSubheading: 'text-sm text-amber-800 font-bold mt-1',
      modalBtn:
        'mt-6 w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-amber-950 font-black text-xs uppercase tracking-wider shadow-md transition-all border border-amber-400',
      matrixHeaderRow: 'border-b-2 border-amber-300 bg-amber-50/80 text-amber-950 font-black',
      matrixDivider: 'divide-y divide-amber-100',
      matrixRowHover: 'hover:bg-amber-50/40',
      matrixAmountText: 'py-3 px-3 font-bold text-amber-800',
      matrixHighlightRow: 'bg-amber-100/70 border-y border-amber-300',
      matrixHighlightText: 'py-3.5 px-3 font-black text-amber-950',
      matrixTopRow: 'bg-gradient-to-r from-amber-100 to-yellow-50',
      floatingBtn:
        'group relative flex items-center gap-3 px-5 py-3.5 rounded-full bg-gradient-to-r from-amber-500 via-amber-400 to-orange-500 text-amber-950 font-black shadow-[0_12px_28px_-6px_rgba(217,119,6,0.45)] border-2 border-amber-200/90 hover:scale-105 active:scale-95 transition-all duration-300 cursor-pointer overflow-hidden ring-2 ring-amber-400/30',
      floatingBtnText: 'text-xs sm:text-sm font-black uppercase tracking-wider text-amber-950',
      footerBg:
        'relative bg-gradient-to-b from-[#240c04] via-[#1c0803] to-[#120401] text-amber-100/80 border-t-2 border-amber-500/40 overflow-hidden',
      footerGlowA:
        'absolute top-0 left-1/4 w-96 h-96 bg-amber-500/10 rounded-full blur-3xl pointer-events-none',
      footerGlowB:
        'absolute bottom-0 right-1/4 w-96 h-96 bg-orange-600/10 rounded-full blur-3xl pointer-events-none',
      footerBrandText:
        'text-2xl font-bold text-amber-200 font-lora tracking-tight group-hover:text-amber-100 transition-colors',
      footerMutedText: 'text-xs text-amber-100/70 leading-relaxed font-normal',
      footerHeading:
        'text-xs font-black uppercase text-amber-400 tracking-wider mb-4 font-serif flex items-center gap-1.5',
      footerLink:
        'text-amber-100/75 hover:text-amber-200 hover:translate-x-1 transition-all inline-flex items-center gap-1 group',
      footerLinkArrow:
        'w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity text-amber-400',
      footerCtaPill:
        'text-amber-300 hover:text-amber-200 font-bold transition-colors inline-flex items-center gap-1.5 bg-amber-900/40 hover:bg-amber-900/60 border border-amber-500/30 px-3 py-1.5 rounded-lg',
      footerIcon: 'w-4 h-4 text-amber-400 shrink-0',
      footerDivider:
        'pt-8 border-t border-amber-900/60 flex items-center justify-center text-xs text-amber-200/60 text-center',
      footerCopyright: 'text-amber-200/60',
    },
  },
};

export const DONATION_THEME_LIST: DonationTheme[] = Object.values(DONATION_THEMES);

export function isValidDonationThemeId(value: unknown): value is DonationThemeId {
  return typeof value === 'string' && value in DONATION_THEMES;
}

export function getDonationTheme(themeId?: string | null): DonationTheme {
  if (isValidDonationThemeId(themeId)) {
    return DONATION_THEMES[themeId];
  }
  return DONATION_THEMES[DEFAULT_DONATION_THEME_ID];
}
