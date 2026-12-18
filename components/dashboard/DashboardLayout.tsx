'use client';

import { useState, useMemo, useEffect } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter, usePathname } from 'next/navigation';
import { useAuth } from '@/components/providers/AuthProvider';
import { logout } from '@/lib/supabase/auth';
import { getRoleDisplayName, getHighestRole } from '@/lib/utils/roles';
import { Menu, X, Home, BarChart3, Users, Settings, LogOut, Upload, Building2, MapPin, UserCheck, CheckCircle2, UserCircle2, Briefcase, Mic, Globe, Radio, Shield, BookOpen, Calendar, CreditCard, MoreHorizontal, ShoppingBag, Database, Heart, PanelLeftClose, PanelLeftOpen, Tent, Clock, Receipt, Trophy } from 'lucide-react';
import ProfileCompletionModal from '@/components/auth/ProfileCompletionModal';
import ChangePasswordModal from '@/components/dashboard/ChangePasswordModal';
import { KeyRound } from 'lucide-react';
import ProfileCreationLoadingModal from '@/components/auth/ProfileCreationLoadingModal';
import { getSmallThumbnailUrl } from '@/lib/utils/google-drive';
import { requestNotificationPermission, getNotificationPermission, isNotificationSupported } from '@/lib/utils/notifications';

import { useEventNotifications } from '@/hooks/useEventNotifications';
import { Bell, X as CloseIcon } from 'lucide-react';
import { useTheme } from '@/components/providers/ThemeProvider';

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const isEffectiveCollapsed = isCollapsed && !isHovered;
  const [sidebarImgError, setSidebarImgError] = useState(false);
  const [topbarImgError, setTopbarImgError] = useState(false);
  const { user, userData, loading } = useAuth();
   const router = useRouter();
   const pathname = usePathname();
   const [showProfileModal, setShowProfileModal] = useState(false);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [awardsFestivalAccess, setAwardsFestivalAccess] = useState<{
    hasEligibleFestival: boolean;
    hasAnyViewerAccess: boolean;
  }>({ hasEligibleFestival: false, hasAnyViewerAccess: false });

  useEffect(() => {
    let active = true;
    if (!userData?.id) {
      setAwardsFestivalAccess({ hasEligibleFestival: false, hasAnyViewerAccess: false });
      return;
    }
    fetch('/api/awards-festival/access')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.success) {
          setAwardsFestivalAccess({
            hasEligibleFestival: Boolean(data.hasEligibleFestival),
            hasAnyViewerAccess: Boolean(data.hasAnyViewerAccess),
          });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [userData?.id]);

   const { theme, themeName, setTheme } = useTheme();

   // Initialize isCollapsed from localStorage or screen width
   useEffect(() => {
     try {
       const saved = localStorage.getItem('sidebar_collapsed');
       if (saved !== null) {
         setIsCollapsed(saved === 'true');
       } else if (typeof window !== 'undefined' && window.innerWidth >= 1024 && window.innerWidth <= 1366) {
         // Auto-collapse on 14" screens for optimum room
         setIsCollapsed(true);
       }
     } catch (e) {}
   }, []);

   const toggleCollapse = () => {
     setIsCollapsed(prev => {
       const next = !prev;
       try { localStorage.setItem('sidebar_collapsed', String(next)); } catch (e) {}
       return next;
     });
   };

   // Keyboard shortcut Ctrl+B to toggle sidebar collapse
   useEffect(() => {
     const handleKeyDown = (e: KeyboardEvent) => {
       if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
         e.preventDefault();
         toggleCollapse();
       }
     };
     window.addEventListener('keydown', handleKeyDown);
     return () => window.removeEventListener('keydown', handleKeyDown);
   }, []);

   const themesList = [
     { id: 'chaitanya', name: 'Chaitanya', dot: 'bg-orange-500'  },
     { id: 'nitai',     name: 'Nitai',     dot: 'bg-blue-600'    },
     { id: 'varaha',    name: 'Varaha',    dot: 'bg-purple-700'  },
     { id: 'rama',      name: 'Rama',      dot: 'bg-emerald-600' },
     { id: 'radharani', name: 'Radharani', dot: 'bg-rose-600'    },
     { id: 'govinda',   name: 'Govinda',   dot: 'bg-slate-400'   },
     { id: 'yamuna',    name: 'Yamuna',    dot: 'bg-amber-700'   },
     { id: 'krishna',   name: 'Krishna',   dot: 'bg-gray-900 border border-white/40' },
   ] as const;

   // Physical Back Button Support for Mobile Menu
   useEffect(() => {
     const handleHashChange = () => {
       if (window.location.hash !== '#menu' && sidebarOpen) {
         setSidebarOpen(false);
       } else if (window.location.hash === '#menu' && !sidebarOpen) {
         setSidebarOpen(true);
       }
     };

     window.addEventListener('popstate', handleHashChange);
     return () => window.removeEventListener('popstate', handleHashChange);
   }, [sidebarOpen]);

   // Close menu when navigating to a new page
   useEffect(() => {
     setSidebarOpen(false);
   }, [pathname]);

  const [showNotificationBanner, setShowNotificationBanner] = useState(false);


  // Enable event (announcement) notifications
  useEventNotifications();

  // Check if profile is incomplete - use new required fields
  // Required fields: state, city, center, initiationStatus, ashram, brahmachariCounselor
  const isProfileComplete = userData?.hierarchy?.state &&
    userData?.hierarchy?.city &&
    userData?.hierarchy?.center &&
    userData?.hierarchy?.initiationStatus &&
    userData?.hierarchy?.ashram &&
    userData?.hierarchy?.brahmachariCounselor;

  const showLoadingModal = !loading && user && !userData;

  // Disable the profile completion modal - we use the complete-profile page instead
  useEffect(() => {
    setShowProfileModal(false);

    // If profile is incomplete and user is authenticated, redirect to complete-profile page
    // This is handled by the callback page, but we can add a check here as a fallback
    if (!loading && user && userData && !isProfileComplete) {
      // Don't redirect here - let the callback page handle it
      // Just ensure the modal doesn't show
    }
  }, [userData, loading, user, isProfileComplete]);




  // Check notification permission on mount
  useEffect(() => {
    if (isNotificationSupported() && getNotificationPermission() === 'default') {
      // Show banner to request permission after 3 seconds
      const timer = setTimeout(() => {
        setShowNotificationBanner(true);
      }, 3000);
      return () => clearTimeout(timer);
    }
  }, []);

  const handleEnableNotifications = async () => {
    const granted = await requestNotificationPermission();
    if (granted) {
      setShowNotificationBanner(false);
    }
  };

  const handleLogout = async () => {
    try {
      await logout();
    } catch (error) {
      console.error('Logout error:', error);
    } finally {
      // Clear all local storage to ensure no auth tokens persist
      if (typeof window !== 'undefined') {
        window.localStorage.clear();
      }

      // Force a full page reload to ensure all auth state is cleared and prevent
      // the login page from redirecting back to dashboard due to stale state
      window.location.href = '/auth/login';
    }
  };

  const isPending = userData?.verificationStatus === 'pending';

  // Compute navigation based on user roles (using useMemo to avoid render-time mutations)
  const navigation = useMemo(() => {
    const userRoles = userData?.role ? (Array.isArray(userData.role) ? userData.role : [userData.role]) : [];
    const hasStudentOnly = userRoles.length === 1 && userRoles[0] === 'student';
    const isSuperAdmin = userRoles.includes('super_admin') || userRoles.includes(8 as any);
    const isLeadership = userRoles.includes('president') || userRoles.includes(10 as any) ||
      userRoles.includes('vice_president') || userRoles.includes(9 as any);
    const hasOrgViewAccess = isSuperAdmin || isLeadership;

    // Check if user has counselor role
    const hasCounselorRole = userRoles.includes('counselor') || userRoles.includes(2) ||
      userRoles.includes('care_giver') || userRoles.includes(20);

    // Check if user has voice_manager role (role 3)
    const hasVoiceManagerRole = userRoles.includes('voice_manager') || userRoles.includes('senior_counselor') || userRoles.includes(3);

    // Check if user has bc_voice_manager role (role 4)
    const hasBCVoiceManagerRole = userRoles.includes('bc_voice_manager') || userRoles.includes(4);

    // Check if user has city_admin role (role 5)
    const hasCityAdminRole = userRoles.includes('city_admin') || userRoles.includes(5);

    // Check if user has state_admin role (role 6)
    const hasStateAdminRole = userRoles.includes('state_admin') || userRoles.includes(6);

    // Check if user has zonal_admin role (role 7)
    const hasZonalAdminRole = userRoles.includes('zonal_admin') || userRoles.includes(7);

    // Check if user has any admin role
    const isAdmin = userRoles.some(role =>
      (typeof role === 'string' && ['super_admin', 'zonal_admin', 'state_admin', 'city_admin', 'center_admin', 'bc_voice_manager'].includes(role)) ||
      (typeof role === 'number' && role >= 4 && role <= 8)
    );

    const baseNavigation = isPending
      ? [
          { name: 'Website Home', href: '/', icon: Globe },
          { name: 'Camps', href: '/dashboard/camp', icon: Tent },
          { name: 'Profile', href: '/dashboard/profile', icon: Settings },
        ]
      : [
          { name: 'Website Home', href: '/', icon: Globe },
          { name: 'Dashboard', href: '/dashboard', icon: Home },
          { name: 'Sadhana', href: '/dashboard/sadhana', icon: BookOpen },
          { name: 'Camps', href: '/dashboard/camp', icon: Tent },
          { name: 'Communications', href: '/dashboard/events', icon: Calendar },
          { name: 'Data Center', href: '/dashboard/data-center', icon: Database },
          { name: 'Policies', href: '/dashboard/policies', icon: BookOpen },
          { name: 'Donations', href: '/dashboard/donations', icon: CreditCard },
          { name: 'Profile', href: '/dashboard/profile', icon: Settings },
        ];

    // Users link moved to Admin Dashboard
    // if (isSuperAdmin || hasBCVoiceManagerRole) {
    //   baseNavigation.push({ name: 'Users', href: '/dashboard/users', icon: Users });
    // }

    if (!isPending) {
      // Add Voice Manager page if user has voice_manager role (role 3)
      if (hasVoiceManagerRole) {
        baseNavigation.push({ name: 'Voice Manager', href: '/dashboard/voice-manager', icon: Mic });
      }

      // Add counselor page if user has counselor role
      // For Super Admins, this is accessed via Admin Dashboard, so hide it here
      if (hasCounselorRole && !isSuperAdmin) {
        baseNavigation.push({ name: 'Counselor', href: '/dashboard/counselor', icon: UserCheck });
      }

      // Add "All Donation Logs" page if user has granted view-only donation logs permission
      const hasAllDonationsView = !isSuperAdmin && Boolean(
        userData?.canViewAllDonations || 
        (userData as any)?.can_view_all_donations || 
        userData?.hierarchy?.canViewAllDonations || 
        userData?.hierarchy?.can_view_all_donations
      );
      if (hasAllDonationsView) {
        baseNavigation.push({ name: 'All Donation Logs', href: '/dashboard/admin/donations', icon: Receipt });
      }



    // Add City Manager page if user has city_admin role (role 5)
    if (hasCityAdminRole) {
      baseNavigation.push({ name: 'City Manager', href: '/dashboard/city-manager', icon: Building2 });
    }

    // Add State Manager page if user has state_admin role (role 6)
    if (hasStateAdminRole) {
      baseNavigation.push({ name: 'State Manager', href: '/dashboard/state-manager', icon: MapPin });
    }

    // Add Zone Manager page if user has zonal_admin role (role 7)
    if (hasZonalAdminRole) {
      baseNavigation.push({ name: 'Zone Manager', href: '/dashboard/zone-manager', icon: MapPin });
    }

    // Add Managing Director Dashboard (Role 11, 12, 13, 21)
    const isManagingDirector = userRoles.some(r =>
      [11, 12, 13, 21].includes(Number(r)) ||
      ['managing_director', 'director', 'central_voice_manager', 'youth_preacher'].includes(String(r))
    );
    if (isManagingDirector) {
      baseNavigation.push({ name: 'Managing Director', href: '/dashboard/managing-director', icon: Briefcase });
    }

    // Add Project Manager Dashboard (Role 14, 15, 16)
    const isProjectManager = userRoles.some(r =>
      [14, 15, 16].includes(Number(r)) ||
      ['project_advisor', 'project_manager', 'acting_manager'].includes(String(r))
    );
    if (isProjectManager) {
      baseNavigation.push({ name: 'Project Manager', href: '/dashboard/project-manager', icon: Briefcase });
    }

    if (awardsFestivalAccess.hasEligibleFestival || (awardsFestivalAccess.hasAnyViewerAccess && !isSuperAdmin)) {
      baseNavigation.push({ name: 'Awards Festival', href: '/dashboard/awards-festival', icon: Trophy });
    }

    // Add Admin Dashboard if user is any admin (except super admin who has it already, handled separately?)
    // Usually Super Admin uses /dashboard/admin. 
    // Managing Director is using /dashboard/managing-director.

    // Check for admin dashboard access
    if (isSuperAdmin || hasBCVoiceManagerRole) {
      // ... existing logic ...
    }
    if (hasZonalAdminRole) {
      baseNavigation.push({ name: 'Zone Manager', href: '/dashboard/zone-manager', icon: Globe });
    }



    // Organization View -> ONLY for Leadership (President/VP), NOT for Super Admin (they access via Admin Dashboard)
    if (isLeadership) {
      baseNavigation.push({ name: 'Organization View', href: '/dashboard/president', icon: BarChart3 });
    }

    if (isSuperAdmin) {
      baseNavigation.push({ name: 'Admin', href: '/dashboard/admin', icon: Shield });
    }
  }

    return baseNavigation;
  }, [userData, isPending, awardsFestivalAccess]);

  return (
    <div className="t-page-bg h-screen flex overflow-hidden transition-colors duration-500">
      {/* Profile Creation Loading Modal */}
      <ProfileCreationLoadingModal isOpen={!!showLoadingModal} />
      <ChangePasswordModal isOpen={showPasswordModal} onClose={() => setShowPasswordModal(false)} userData={userData} />

      {/* Profile Completion Modal */}
      {showProfileModal && !isProfileComplete && !showLoadingModal && (
        <ProfileCompletionModal
          isOpen={showProfileModal}
          onComplete={() => {
            setShowProfileModal(false);
            // The modal will reload the page after completion
          }}
        />
      )}

      {/* Mobile sidebar backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/20 backdrop-blur-sm z-20 lg:hidden transition-opacity duration-300"
          onClick={() => {
            if (window.location.hash === '#menu') {
              window.history.back();
            } else {
              setSidebarOpen(false);
            }
          }}
        />
      )}

      {/* Spacer for collapsed sidebar so page doesn't shift when hovering */}
      {isCollapsed && (
        <div className="hidden lg:block w-[72px] flex-shrink-0 transition-all duration-300" />
      )}

      {/* Sidebar / More Menu */}
      <div
        onMouseEnter={() => {
          if (isCollapsed) setIsHovered(true);
        }}
        onMouseLeave={() => {
          if (isCollapsed) setIsHovered(false);
        }}
        className={`fixed z-30 transition-all duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] 
          t-sidebar-gradient shadow-2xl lg:shadow-none
          w-72 ${
            isCollapsed
              ? isEffectiveCollapsed
                ? 'lg:w-[72px]'
                : 'lg:w-64 lg:shadow-2xl lg:z-40'
              : 'lg:w-60 xl:w-64 2xl:w-72'
          }
          ${isCollapsed ? 'lg:fixed lg:top-0 lg:left-0 lg:bottom-0' : 'lg:static'}
          bottom-[88px] lg:bottom-0 lg:top-0 right-0 lg:left-0
          max-h-[calc(100vh-140px)] lg:max-h-none lg:h-screen
          ${sidebarOpen ? 'translate-x-0 opacity-100' : 'translate-x-full opacity-0 lg:opacity-100 lg:translate-x-0'} 
          lg:block lg:translate-x-0 lg:border-r lg:border-white/10
          rounded-t-[2.5rem] lg:rounded-none
          ${!sidebarOpen ? 'pointer-events-none lg:pointer-events-auto' : 'pointer-events-auto'}
          flex flex-col flex-shrink-0
        `}
      >
        <div className="flex flex-col h-full relative overflow-hidden">
          {/* Header */}
          <div className={`flex items-center ${isEffectiveCollapsed ? 'lg:justify-center lg:px-2' : 'justify-between px-5 lg:px-4'} h-14 border-b border-white/10 flex-shrink-0 relative z-10 bg-transparent lg:rounded-none rounded-tl-[2rem]`}>
            {isEffectiveCollapsed ? (
              <div className="flex items-center justify-center w-full py-1">
                <button
                  onClick={toggleCollapse}
                  className="hidden lg:flex items-center justify-center w-10 h-10 text-amber-300 hover:text-white rounded-xl bg-white/10 hover:bg-white/20 border border-white/10 transition-all cursor-pointer shadow-xs group"
                  title="Expand Sidebar (Click to Pin Open)"
                >
                  <PanelLeftOpen className="h-5 w-5 transition-transform group-hover:scale-110" />
                </button>
              </div>
            ) : (
              <>
                <Link 
                  href="/dashboard" 
                  className="flex items-center space-x-2.5 group hover:opacity-90 transition-opacity"
                  title="VOICE Gurukul Dashboard"
                >
                  <div className="flex flex-col">
                    <h1 className="text-sm lg:text-base font-extrabold text-white font-display tracking-wider uppercase group-hover:text-amber-300 transition-colors truncate">
                      VOICE Gurukul
                    </h1>
                    <p className="text-[9px] font-bold text-amber-400/90 tracking-wider uppercase -mt-0.5 whitespace-nowrap">
                      Rekindling Wisdom, Reviving Love
                    </p>
                  </div>
                </Link>
                <div className="flex items-center gap-1">
                  <Link
                    href="/"
                    className="hidden lg:flex items-center justify-center p-2 rounded-xl text-white/70 hover:text-white hover:bg-white/10 transition-all cursor-pointer"
                    title="Go to Public Website Home"
                  >
                    <Globe className="h-4 w-4 text-amber-300" />
                  </Link>
                  <button
                    onClick={toggleCollapse}
                    className="hidden lg:flex text-white/70 hover:text-white hover:bg-white/10 p-2 rounded-xl transition-all cursor-pointer border border-transparent hover:border-white/10"
                    title="Collapse Sidebar (Ctrl+B)"
                  >
                    <PanelLeftClose className="h-4 w-4" />
                  </button>
                </div>
              </>
            )}
            <button
              onClick={() => {
                if (window.location.hash === '#menu') {
                  window.history.back();
                } else {
                  setSidebarOpen(false);
                }
              }}
              className="lg:hidden text-white/60 hover:text-white hover:bg-white/10 p-2 rounded-lg transition-all duration-200"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Navigation */}
          <div className="flex-1 overflow-y-auto py-2.5 px-2.5 lg:px-2 sidebar-scroll relative z-10">
            <nav className="space-y-1">
              {navigation.map((item) => {
                const Icon = item.icon;
                const isMobileHidden = ['Dashboard', 'Sadhana', 'Communications', 'Data Center', 'Donations'].includes(item.name);
                const isActive = pathname === item.href;
                return (
                  <Link
                    key={item.name}
                    href={item.href}
                    title={isEffectiveCollapsed ? item.name : undefined}
                    className={`group items-center ${isEffectiveCollapsed ? 'lg:justify-center lg:px-2' : 'px-3 lg:px-3'} py-2 lg:py-2 rounded-xl transition-all duration-200 ${isMobileHidden ? 'hidden lg:flex' : 'flex'} ${
                      isActive 
                        ? 'bg-black/25 text-white font-black shadow-inner border-l-4 border-amber-200 ring-1 ring-white/10' 
                        : 'text-amber-100 hover:bg-black/15 hover:text-white'
                    }`}
                    onClick={() => setSidebarOpen(false)}
                  >
                    <div className={`relative z-10 flex items-center ${isEffectiveCollapsed ? 'lg:justify-center' : 'w-full'}`}>
                      <div className={`p-1.5 rounded-lg transition-all duration-200 flex-shrink-0 ${
                        isActive ? 'bg-amber-300 text-slate-950 font-black shadow-xs' : 'bg-black/15 text-amber-200 group-hover:bg-black/25 group-hover:text-white'
                      }`}>
                        <Icon className="h-4 w-4 transition-colors duration-200" />
                      </div>
                      {!isEffectiveCollapsed && (
                        <span className="ml-3 font-bold text-[10.5px] lg:text-[11px] tracking-wider uppercase font-sans truncate drop-shadow-2xs">
                          {item.name}
                        </span>
                      )}
                    </div>
                  </Link>
                );
              })}
            </nav>
          </div>

          {/* Theme Selector Dropdown */}
          {!isEffectiveCollapsed ? (
            <div className="px-3 py-2 border-t border-white/10 bg-black/15 relative z-10">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[9px] font-bold tracking-widest text-white/50 uppercase">
                  Theme
                </span>
                <select
                  value={theme}
                  onChange={(e) => setTheme(e.target.value as any)}
                  className="w-full bg-white/10 text-white border border-white/20 rounded-lg px-2 py-1 text-[10.5px] font-semibold focus:outline-none focus:ring-1 focus:ring-white/40 cursor-pointer max-w-[130px]"
                >
                  {themesList.map((t) => (
                    <option key={t.id} value={t.id} className="text-gray-900 bg-white font-sans">
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : (
            <div className="py-2 border-t border-white/10 bg-black/15 flex justify-center relative z-10">
              <button
                onClick={() => {
                  const curIdx = themesList.findIndex(t => t.id === theme);
                  const nextIdx = (curIdx + 1) % themesList.length;
                  setTheme(themesList[nextIdx].id as any);
                }}
                className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
                title={`Theme: ${themeName} (Click to switch)`}
              >
                <span className={`w-2.5 h-2.5 rounded-full ${themesList.find(t => t.id === theme)?.dot || 'bg-white'}`} />
              </button>
            </div>
          )}

          {/* User Profile Section (Click to Open Account Security & Password) */}
          <div className="border-t border-white/10 p-2.5 lg:p-2 flex-shrink-0 relative z-10 bg-black/25">
            {!isEffectiveCollapsed ? (
              <button
                type="button"
                onClick={() => setShowPasswordModal(true)}
                className="w-full text-left flex items-center justify-between mb-1.5 p-2 bg-white/10 hover:bg-white/20 rounded-xl border border-white/10 hover:border-white/25 transition-all cursor-pointer group shadow-2xs"
                title="Account Security & Password Settings"
              >
                <div className="flex items-center min-w-0 flex-1">
                  <div className="mr-2 flex-shrink-0">
                    <div className="relative">
                      {userData?.profileImage && !sidebarImgError ? (
                        <Image
                          src={getSmallThumbnailUrl(userData.profileImage) || userData.profileImage}
                          alt={userData.name || 'Profile'}
                          width={28}
                          height={28}
                          className="w-7 h-7 rounded-full object-cover border border-white/20 shadow-sm group-hover:ring-2 group-hover:ring-amber-300 transition-all"
                          unoptimized={true}
                          onError={() => setSidebarImgError(true)}
                        />
                      ) : (
                        <div className="w-7 h-7 rounded-full bg-white/15 border border-white/20 shadow-sm flex items-center justify-center group-hover:bg-white/25 transition-colors">
                          <UserCircle2 className="w-4 h-4 text-white" />
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[11px] font-bold text-white truncate uppercase tracking-tight group-hover:text-amber-200 transition-colors">
                      {userData?.name}
                    </p>
                    {getHighestRole(userData?.role || 'student') !== 'student' && (
                      <p className="text-[8.5px] text-white/60 font-medium truncate uppercase">
                        {getRoleDisplayName(getHighestRole(userData?.role || 'student'))}
                      </p>
                    )}
                  </div>
                </div>
                <div className="p-1 rounded-md text-white/40 group-hover:text-amber-300 transition-colors flex-shrink-0" title="Security & Password">
                  <KeyRound className="w-3.5 h-3.5" />
                </div>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowPasswordModal(true)}
                className="w-full flex justify-center mb-1.5 cursor-pointer hover:opacity-80 transition group"
                title={`Account Security & Password (${userData?.name})`}
              >
                {userData?.profileImage && !sidebarImgError ? (
                  <Image
                    src={getSmallThumbnailUrl(userData.profileImage) || userData.profileImage}
                    alt={userData.name || 'Profile'}
                    width={28}
                    height={28}
                    className="w-7 h-7 rounded-full object-cover border border-white/20 shadow-sm group-hover:ring-2 group-hover:ring-amber-300 transition-all"
                    unoptimized={true}
                    onError={() => setSidebarImgError(true)}
                  />
                ) : (
                  <div className="w-7 h-7 rounded-full bg-white/15 border border-white/20 shadow-sm flex items-center justify-center group-hover:bg-white/25 transition-colors">
                    <UserCircle2 className="w-4 h-4 text-white" />
                  </div>
                )}
              </button>
            )}

            <button
              onClick={handleLogout}
              className={`group flex items-center justify-center w-full ${isEffectiveCollapsed ? 'py-1.5 px-0' : 'px-3 py-1.5'} text-white/60 hover:text-red-400 hover:bg-white/5 rounded-lg transition-all duration-200 font-bold text-[9.5px] uppercase tracking-wider`}
              title="Logout Session"
            >
              <LogOut className={`h-3.5 w-3.5 ${!isEffectiveCollapsed ? 'mr-1.5' : ''} text-white/60 group-hover:text-red-400 transition-colors`} />
              {!isEffectiveCollapsed && <span>Logout</span>}
            </button>
          </div>
        </div>

      </div>

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top bar: Hidden on Laptop/Desktop view (lg+) as Profile & Logout are already in the Left Sidebar */}
        <div className="lg:hidden sticky top-0 z-10 bg-white/95 backdrop-blur-md shadow-sm h-14 flex items-center px-3 sm:px-4 flex-shrink-0 border-b border-gray-200/60 justify-between">
          <div className="flex items-center gap-2.5">
            <button
              onClick={toggleCollapse}
              className="hidden lg:flex items-center justify-center w-8 h-8 rounded-lg text-gray-500 hover:text-gray-900 hover:bg-gray-100 transition-all border border-gray-200/70 shadow-sm bg-white"
              title={isCollapsed ? "Expand Sidebar (Ctrl+B)" : "Collapse Sidebar (Ctrl+B)"}
            >
              {isCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            </button>
            <Link href="/" className="lg:hidden font-display font-bold text-lg t-text-accent transition-colors duration-500 hover:opacity-80">
              VOICE Gurukul
            </Link>
          </div>

          <div className="flex-1 flex items-center justify-center sm:justify-start px-2 lg:px-4">
            {isPending && (
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-300 shadow-sm animate-pulse">
                <Clock className="w-3.5 h-3.5 text-amber-600" />
                <span>Approval Pending • Camps Accessible</span>
              </div>
            )}
          </div>

          {/* User Profile & Logout */}
          <div className="flex items-center gap-2 lg:gap-3">
            {/* User Profile */}
            <div className="flex items-center gap-2 lg:gap-2.5 px-2 py-1 lg:px-2.5 lg:py-1.5 t-bg-light rounded-lg transition-all duration-200 border t-border">
              <div className="relative">
                <div className="absolute inset-0 bg-white/20 rounded-full blur-sm opacity-30"></div>
                {userData?.profileImage && !topbarImgError ? (
                  <Image
                    src={getSmallThumbnailUrl(userData.profileImage) || userData.profileImage}
                    alt={userData.name || 'Profile'}
                    width={28}
                    height={28}
                    className="relative w-7 h-7 rounded-full object-cover border-2 border-white shadow-sm"
                    unoptimized={true}
                    onError={() => setTopbarImgError(true)}
                  />
                ) : (
                  <div className="relative w-7 h-7 rounded-full bg-white border-2 border-white shadow-sm flex items-center justify-center">
                    <UserCircle2 className="w-4 h-4 t-text-accent" />
                  </div>
                )}
              </div>
              <div className="hidden sm:flex flex-col">
                <p className="text-xs font-semibold text-gray-800 leading-tight max-w-[120px] truncate">
                  {userData?.name}
                </p>
                {getHighestRole(userData?.role || 'student') !== 'student' && (
                  <p className="text-[10px] text-gray-500 leading-tight">
                    {getRoleDisplayName(getHighestRole(userData?.role || 'student'))}
                  </p>
                )}
              </div>
            </div>

            {/* Logout Button */}
            <button
              onClick={handleLogout}
              className="group flex items-center justify-center lg:gap-1.5 w-8 h-8 lg:w-auto lg:h-auto lg:px-2.5 lg:py-1.5 text-red-600 bg-red-50 hover:bg-red-500 hover:text-white rounded-lg transition-all duration-200 font-medium border border-red-100 hover:border-red-500 hover:shadow-sm"
              title="Logout"
            >
              <LogOut className="h-4 w-4 lg:h-3.5 lg:w-3.5 group-hover:rotate-12 transition-transform duration-200" />
              <span className="hidden lg:inline text-xs font-semibold">Logout</span>
            </button>
          </div>
        </div>

        {/* Pending Approval notice for Laptop/Desktop view */}
        {isPending && (
          <div className="hidden lg:flex items-center justify-center py-1.5 px-4 bg-amber-50 border-b border-amber-200 text-xs font-semibold text-amber-800">
            <Clock className="w-3.5 h-3.5 text-amber-600 mr-1.5" />
            <span>Approval Pending • Camps Accessible</span>
          </div>
        )}

        {/* Notification Permission Banner */}
        {showNotificationBanner && (
          <div className="fixed top-4 right-4 z-50 max-w-md">
            <div className="bg-gradient-to-r from-blue-600 to-cyan-600 text-white rounded-xl shadow-2xl p-4 animate-in slide-in-from-top duration-300">
              <div className="flex items-start gap-3">
                <Bell className="h-6 w-6 flex-shrink-0 mt-0.5" />
                <div className="flex-1">
                  <h3 className="font-bold text-lg mb-1">Enable Notifications</h3>
                  <p className="text-sm text-blue-50 mb-3">
                    Get instant notifications when you receive new messages, just like WhatsApp!
                  </p>
                  <div className="flex gap-2">
                    <button
                      onClick={handleEnableNotifications}
                      className="px-4 py-2 bg-white text-blue-600 rounded-lg font-semibold hover:bg-blue-50 transition-colors text-sm"
                    >
                      Enable
                    </button>
                    <button
                      onClick={() => setShowNotificationBanner(false)}
                      className="px-4 py-2 bg-blue-700 hover:bg-blue-800 rounded-lg font-semibold transition-colors text-sm"
                    >
                      Later
                    </button>
                  </div>
                </div>
                <button
                  onClick={() => setShowNotificationBanner(false)}
                  className="text-white hover:text-blue-200 transition-colors"
                >
                  <CloseIcon className="h-5 w-5" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Page content */}
        <main className="flex-1 p-3 pb-24 sm:p-4 lg:p-5 lg:pb-8 xl:p-6 2xl:p-8 overflow-y-auto overflow-x-hidden min-w-0">{children}</main>

        {/* Mobile Bottom Navigation */}
        <div className="t-gradient lg:hidden fixed bottom-0 left-0 right-0 shadow-2xl z-40 px-1 pb-2 pb-safe border-t border-white/10 transition-all duration-500">
          <div className="flex justify-around items-center h-20">
            {isPending ? (
              <>
                <Link 
                  href="/dashboard/camp" 
                  className={`flex flex-col items-center justify-center flex-1 py-2 transition-all duration-300 ${pathname?.startsWith('/dashboard/camp') ? 'text-white scale-110 drop-shadow-[0_0_8px_rgba(255,255,255,0.5)]' : 'text-white/60 hover:text-white'}`}
                >
                  <Tent className="h-5 w-5 mb-1" />
                  <span className="text-[10px] font-medium">Camps</span>
                </Link>
                <Link 
                  href="/dashboard/profile" 
                  className={`flex flex-col items-center justify-center flex-1 py-2 transition-all duration-300 ${pathname === '/dashboard/profile' ? 'text-white scale-110 drop-shadow-[0_0_8px_rgba(255,255,255,0.5)]' : 'text-white/60 hover:text-white'}`}
                >
                  <Settings className="h-5 w-5 mb-1" />
                  <span className="text-[10px] font-medium">Profile</span>
                </Link>
                <button 
                  onClick={() => {
                    if (!sidebarOpen) {
                      window.location.hash = 'menu';
                    } else {
                      if (window.location.hash === '#menu') {
                        window.history.back();
                      } else {
                        setSidebarOpen(false);
                      }
                    }
                  }}
                  className={`flex flex-col items-center justify-center flex-1 py-2 transition-all duration-300 ${sidebarOpen ? 'text-white scale-110 drop-shadow-[0_0_8px_rgba(255,255,255,0.5)]' : 'text-white/60 hover:text-white'}`}
                >
                  <MoreHorizontal className="h-5 w-5 mb-1" />
                  <span className="text-[10px] font-medium">Menu</span>
                </button>
              </>
            ) : (
              <>
                <Link 
                  href="/dashboard" 
                  className={`flex flex-col items-center justify-center flex-1 py-2 transition-all duration-300 ${pathname === '/dashboard' ? 'text-white scale-110 drop-shadow-[0_0_8px_rgba(255,255,255,0.5)]' : 'text-white/60 hover:text-white'}`}
                >
                  <Home className="h-5 w-5 mb-1" />
                  <span className="text-[10px] font-medium">Home</span>
                </Link>
                <Link 
                  href="/dashboard/sadhana" 
                  className={`flex flex-col items-center justify-center flex-1 py-2 transition-all duration-300 ${pathname === '/dashboard/sadhana' ? 'text-white scale-110 drop-shadow-[0_0_8px_rgba(255,255,255,0.5)]' : 'text-white/60 hover:text-white'}`}
                >
                  <BookOpen className="h-5 w-5 mb-1" />
                  <span className="text-[10px] font-medium">Sadhana</span>
                </Link>
                <Link 
                  href="/dashboard/camp" 
                  className={`flex flex-col items-center justify-center flex-1 py-2 transition-all duration-300 ${pathname?.startsWith('/dashboard/camp') ? 'text-white scale-110 drop-shadow-[0_0_8px_rgba(255,255,255,0.5)]' : 'text-white/60 hover:text-white'}`}
                >
                  <Tent className="h-5 w-5 mb-1" />
                  <span className="text-[10px] font-medium">Camps</span>
                </Link>
                <Link 
                  href="/dashboard/events" 
                  className={`flex flex-col items-center justify-center flex-1 py-2 transition-all duration-300 ${pathname === '/dashboard/events' ? 'text-white scale-110 drop-shadow-[0_0_8px_rgba(255,255,255,0.5)]' : 'text-white/60 hover:text-white'}`}
                >
                  <Bell className="h-5 w-5 mb-1" />
                  <span className="text-[10px] font-medium">Connect</span>
                </Link>
                <Link 
                  href="/dashboard/donations" 
                  className={`flex flex-col items-center justify-center flex-1 py-2 transition-all duration-300 ${pathname === '/dashboard/donations' ? 'text-white scale-110 drop-shadow-[0_0_8px_rgba(255,255,255,0.5)]' : 'text-white/60 hover:text-white'}`}
                >
                  <Heart className="h-5 w-5 mb-1" />
                  <span className="text-[10px] font-medium">Donate</span>
                </Link>
                <button 
                  onClick={() => {
                    if (!sidebarOpen) {
                      window.location.hash = 'menu';
                    } else {
                      if (window.location.hash === '#menu') {
                        window.history.back();
                      } else {
                        setSidebarOpen(false);
                      }
                    }
                  }}
                  className={`flex flex-col items-center justify-center flex-1 py-2 transition-all duration-300 ${sidebarOpen ? 'text-white scale-110 drop-shadow-[0_0_8px_rgba(255,255,255,0.5)]' : 'text-white/60 hover:text-white'}`}
                >
                  <MoreHorizontal className="h-5 w-5 mb-1" />
                  <span className="text-[10px] font-medium">More</span>
                </button>
              </>
            )}
          </div>
        </div>


      </div>
    </div>
  );
}
