'use client';

import { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import {
  Plus,
  Search,
  Filter,
  Download,
  MoreVertical,
  Clock,
  CheckCircle2,
  XCircle,
  LayoutGrid,
  List,
  ArrowUpRight,
  IndianRupee,
  Users,
  ShieldCheck,
  CreditCard,
  Zap,
  Info,
  Loader2,
  Lock,
  Mail,
  X,
  UserCheck,
  MapPin,
  RotateCcw,
  Phone,
  HeartHandshake,
  UserPlus,
  Trash2,
  ToggleLeft,
  ToggleRight,
  Check,
  Sparkles,
  Palette,
  Eye
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { supabase } from '@/lib/supabase/config';
import {
  fetchAllDonations,
  fetchBehalfDevotees,
  searchUsersForBehalf,
  addBehalfDevotee,
  deleteBehalfDevotee,
  toggleBehalfDevoteeStatus,
  fetchBehalfChangeRequests,
  approveBehalfChangeRequest,
  rejectBehalfChangeRequest,
  adminResetUserBehalf,
  fetchDonationTheme,
  updateDonationTheme
} from './actions';
import {
  DONATION_THEME_LIST,
  DEFAULT_DONATION_THEME_ID,
  type DonationThemeId
} from '@/lib/donations/themes';

// Custom Modal Component for Secure Gateway Toggle
const ConfirmationModal = ({ isOpen, onClose, onConfirm, gateway, isLoading }: any) => {
  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="bg-white rounded-[2rem] shadow-2xl border border-white max-w-md w-full overflow-hidden"
      >
        <div className="bg-orange-600 p-8 text-white relative flex flex-col items-center">
          <div className="w-16 h-16 bg-white/20 backdrop-blur-xl rounded-2xl flex items-center justify-center mb-4 border border-white/30">
            <Lock className="w-8 h-8 text-white" />
          </div>
          <h2 className="text-2xl font-black text-center mb-2 tracking-tight">Security Approval</h2>
          <p className="text-orange-100 text-sm text-center font-bold opacity-80 uppercase tracking-widest">Action Required</p>
        </div>

        <div className="p-8 space-y-6">
          <div className="bg-slate-50 p-6 rounded-2xl border border-slate-100 flex items-center gap-4">
            <div className={`p-3 rounded-xl ${gateway === 'razorpay' ? 'bg-indigo-50 text-indigo-600' : 'bg-orange-50 text-orange-600'}`}>
              <Zap className="w-6 h-6" />
            </div>
            <div>
              <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-0.5">Switching to</p>
              <h3 className="text-lg font-black text-slate-800">{gateway?.toUpperCase()}</h3>
            </div>
          </div>

          <p className="text-slate-500 text-sm font-bold leading-relaxed text-center px-4">
            For security, an approval link will be sent to <span className="text-orange-600">smvd@voicepune.com</span>.
            The gateway will only change after email confirmation.
          </p>

          <div className="flex flex-col gap-3">
            <button
              disabled={isLoading}
              onClick={onConfirm}
              className="w-full py-4 bg-slate-800 text-white rounded-2xl font-black uppercase text-xs tracking-widest hover:bg-slate-900 transition-all flex items-center justify-center gap-2 group"
            >
              {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4 group-hover:scale-110 transition-transform" />}
              Send Approval Email
            </button>
            <button onClick={onClose} className="w-full py-4 text-slate-400 font-black uppercase text-[10px] tracking-widest hover:text-slate-600 transition-colors">
              I changed my mind
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
};

export default function AdminDonationsPage() {
  const router = useRouter();
  const [view, setView] = useState<'grid' | 'table'>('table');
  const [donations, setDonations] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [isViewOnly, setIsViewOnly] = useState(false);
  const [activeGateway, setActiveGateway] = useState('razorpay');
  const [pendingGateway, setPendingGateway] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isToggling, setIsToggling] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedGateway, setSelectedGateway] = useState<string | null>(null);
  const [user, setUser] = useState<any>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [collectors, setCollectors] = useState<Record<string, {
    name: string;
    slug?: string;
    parentCenter: string;
    parentTemple: string;
    currentCenter: string;
    currentTemple: string;
    center: string;
    temple: string;
  }>>({});
  const [centers, setCenters] = useState<string[]>([]);
  const [usersWithoutSlugs, setUsersWithoutSlugs] = useState<any[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [activeTab, setActiveTab] = useState<'donations' | 'behalf-list' | 'missing-links' | 'theme'>('donations');
  const [activeDonationTheme, setActiveDonationTheme] = useState<DonationThemeId>(DEFAULT_DONATION_THEME_ID);
  const [isUpdatingTheme, setIsUpdatingTheme] = useState<string | null>(null);
  const [themeNotice, setThemeNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Behalf Devotees Management State
  const [behalfDevotees, setBehalfDevotees] = useState<any[]>([]);
  const [loadingBehalfDevotees, setLoadingBehalfDevotees] = useState(false);
  const [behalfSearchTerm, setBehalfSearchTerm] = useState('');
  const [isAddDevoteeModalOpen, setIsAddDevoteeModalOpen] = useState(false);
  const [devoteeSearchQuery, setDevoteeSearchQuery] = useState('');
  const [devoteeSearchResults, setDevoteeSearchResults] = useState<any[]>([]);
  const [isSearchingUsers, setIsSearchingUsers] = useState(false);
  const [isAddingDevotee, setIsAddingDevotee] = useState(false);
  const [manualDevoteeMode, setManualDevoteeMode] = useState(false);
  const [manualDevoteeForm, setManualDevoteeForm] = useState({
    name: '',
    email: '',
    phone: '',
    center: '',
    temple: ''
  });
  const [feedbackNotice, setFeedbackNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Behalf Change Requests State
  const [behalfSubTab, setBehalfSubTab] = useState<'devotees' | 'requests'>('devotees');
  const [behalfChangeRequests, setBehalfChangeRequests] = useState<any[]>([]);
  const [loadingChangeRequests, setLoadingChangeRequests] = useState(false);
  const [isProcessingRequest, setIsProcessingRequest] = useState<string | null>(null);

  // Helper to extract parent and current center/temple for any donation
  const getDonationCenters = (donation: any) => {
    const collector = collectors[donation.tag_user_id];
    const metaCollector = donation.metadata?.collector;

    const parentCenter = metaCollector?.parent_center || collector?.parentCenter || donation.center || 'None';
    const parentTemple = metaCollector?.parent_temple || collector?.parentTemple || donation.temple || 'None';
    const currentCenter = metaCollector?.current_center || collector?.currentCenter || 'None';
    const currentTemple = metaCollector?.current_temple || collector?.currentTemple || 'None';

    return { parentCenter, parentTemple, currentCenter, currentTemple };
  };

  // Filtering State
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCollector, setSelectedCollector] = useState('all');
  const [selectedOnBehalf, setSelectedOnBehalf] = useState('all');
  const [selectedCurrentTemple, setSelectedCurrentTemple] = useState('all');
  const [selectedCurrentCenter, setSelectedCurrentCenter] = useState('all');
  const [selectedParentTemple, setSelectedParentTemple] = useState('all');
  const [selectedParentCenter, setSelectedParentCenter] = useState('all');
  const [selectedStatus, setSelectedStatus] = useState('captured');
  const [templeList, setTempleList] = useState<string[]>([]);

  // Pagination State
  const [pageSize, setPageSize] = useState(10);
  const [currentPage, setCurrentPage] = useState(1);

  // Dynamic Filter Options - Current Hierarchy
  const availableCurrentTemples = useMemo(() => {
    const ts = new Set<string>();
    donations.forEach(d => {
      const { currentTemple } = getDonationCenters(d);
      if (currentTemple && currentTemple !== 'General' && currentTemple !== 'None') ts.add(currentTemple);
    });
    Object.values(collectors).forEach(c => {
      if (c.currentTemple && c.currentTemple !== 'General' && c.currentTemple !== 'None') ts.add(c.currentTemple);
    });
    return Array.from(ts).sort();
  }, [donations, collectors]);

  const availableCurrentCenters = useMemo(() => {
    const cs = new Set<string>();
    donations.forEach(d => {
      const { currentCenter, currentTemple } = getDonationCenters(d);
      const matchesTemple = selectedCurrentTemple === 'all' || currentTemple === selectedCurrentTemple;
      if (matchesTemple && currentCenter && currentCenter !== 'General' && currentCenter !== 'No Center' && currentCenter !== 'None') {
        cs.add(currentCenter);
      }
    });
    Object.values(collectors).forEach(c => {
      const matchesTemple = selectedCurrentTemple === 'all' || c.currentTemple === selectedCurrentTemple;
      if (matchesTemple && c.currentCenter && c.currentCenter !== 'General' && c.currentCenter !== 'No Center' && c.currentCenter !== 'None') {
        cs.add(c.currentCenter);
      }
    });
    return Array.from(cs).sort();
  }, [donations, selectedCurrentTemple, collectors]);

  // Dynamic Filter Options - Parent Hierarchy
  const availableParentTemples = useMemo(() => {
    const ts = new Set<string>();
    donations.forEach(d => {
      const { parentTemple } = getDonationCenters(d);
      if (parentTemple && parentTemple !== 'General' && parentTemple !== 'None') ts.add(parentTemple);
    });
    Object.values(collectors).forEach(c => {
      if (c.parentTemple && c.parentTemple !== 'General' && c.parentTemple !== 'None') ts.add(c.parentTemple);
    });
    return Array.from(ts).sort();
  }, [donations, collectors]);

  const availableParentCenters = useMemo(() => {
    const cs = new Set<string>();
    donations.forEach(d => {
      const { parentCenter, parentTemple } = getDonationCenters(d);
      const matchesTemple = selectedParentTemple === 'all' || parentTemple === selectedParentTemple;
      if (matchesTemple && parentCenter && parentCenter !== 'General' && parentCenter !== 'No Center' && parentCenter !== 'None') {
        cs.add(parentCenter);
      }
    });
    Object.values(collectors).forEach(c => {
      const matchesTemple = selectedParentTemple === 'all' || c.parentTemple === selectedParentTemple;
      if (matchesTemple && c.parentCenter && c.parentCenter !== 'General' && c.parentCenter !== 'No Center' && c.parentCenter !== 'None') {
        cs.add(c.parentCenter);
      }
    });
    return Array.from(cs).sort();
  }, [donations, selectedParentTemple, collectors]);

  const availableCollectors = useMemo(() => {
    const ids = new Set<string>();
    donations.forEach(d => {
      const { parentCenter, parentTemple, currentCenter, currentTemple } = getDonationCenters(d);
      const matchesCurrentTemple = selectedCurrentTemple === 'all' || currentTemple === selectedCurrentTemple;
      const matchesCurrentCenter = selectedCurrentCenter === 'all' || currentCenter === selectedCurrentCenter;
      const matchesParentTemple = selectedParentTemple === 'all' || parentTemple === selectedParentTemple;
      const matchesParentCenter = selectedParentCenter === 'all' || parentCenter === selectedParentCenter;
      if (matchesCurrentTemple && matchesCurrentCenter && matchesParentTemple && matchesParentCenter && d.tag_user_id) {
        ids.add(d.tag_user_id);
      }
    });
    return Array.from(ids)
      .map(id => ({
        id,
        name: collectors[id]?.name || 'Unknown',
        slug: collectors[id]?.slug || ''
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [donations, selectedCurrentTemple, selectedCurrentCenter, selectedParentTemple, selectedParentCenter, collectors]);

  const filteredDonations = useMemo(() => {
    return donations.filter(d => {
      const search = searchTerm.toLowerCase().trim();
      const name = (d.donor_name || '').toLowerCase();
      const email = (d.donor_email || '').toLowerCase();
      const phone = (d.donor_phone || d.donor_mobile || '').toLowerCase();
      const pan = (d.donor_pan || '').toLowerCase();
      const tx = (d.txnid || d.id || '').toLowerCase();
      const collectorObj = collectors[d.tag_user_id];
      const collectorName = (collectorObj?.name || d.metadata?.collector?.name || '').toLowerCase();
      const collectorSlug = (
        collectorObj?.slug ||
        d.collector_slug ||
        d.metadata?.collector_slug ||
        d.metadata?.collector?.slug ||
        d.tag_user_id ||
        ''
      ).toLowerCase();
      const onBehalfName = (d.on_behalf_of_name || d.metadata?.on_behalf_of?.name || '').toLowerCase();

      const matchesSearch = !search ||
        name.includes(search) ||
        email.includes(search) ||
        phone.includes(search) ||
        pan.includes(search) ||
        tx.includes(search) ||
        collectorName.includes(search) ||
        collectorSlug.includes(search) ||
        onBehalfName.includes(search);

      const matchesCollector = selectedCollector === 'all' || d.tag_user_id === selectedCollector;

      const matchesOnBehalf = selectedOnBehalf === 'all'
        ? true
        : selectedOnBehalf === 'direct'
          ? (!d.on_behalf_of_id && !d.on_behalf_of_name)
          : selectedOnBehalf === 'any_behalf'
            ? Boolean(d.on_behalf_of_id || d.on_behalf_of_name)
            : (
              d.on_behalf_of_id === selectedOnBehalf ||
              (d.on_behalf_of_name && behalfDevotees.find(bd => bd.id === selectedOnBehalf)?.name?.toLowerCase() === d.on_behalf_of_name.toLowerCase())
            );

      const { parentCenter, parentTemple, currentCenter, currentTemple } = getDonationCenters(d);
      const matchesCurrentTemple = selectedCurrentTemple === 'all' || currentTemple === selectedCurrentTemple;
      const matchesCurrentCenter = selectedCurrentCenter === 'all' || currentCenter === selectedCurrentCenter;
      const matchesParentTemple = selectedParentTemple === 'all' || parentTemple === selectedParentTemple;
      const matchesParentCenter = selectedParentCenter === 'all' || parentCenter === selectedParentCenter;

      const matchesStatus = selectedStatus === 'all'
        ? true
        : selectedStatus === 'captured'
          ? (d.payment_status === 'captured' || d.payment_status === 'success')
          : d.payment_status === selectedStatus;

      return matchesSearch && matchesCollector && matchesOnBehalf && matchesCurrentTemple && matchesCurrentCenter && matchesParentTemple && matchesParentCenter && matchesStatus;
    });
  }, [donations, searchTerm, selectedCollector, selectedOnBehalf, selectedCurrentTemple, selectedCurrentCenter, selectedParentTemple, selectedParentCenter, selectedStatus, collectors, behalfDevotees]);

  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (searchTerm.trim()) count++;
    if (selectedCollector !== 'all') count++;
    if (selectedOnBehalf !== 'all') count++;
    if (selectedCurrentTemple !== 'all') count++;
    if (selectedCurrentCenter !== 'all') count++;
    if (selectedParentTemple !== 'all') count++;
    if (selectedParentCenter !== 'all') count++;
    if (selectedStatus !== 'captured') count++;
    return count;
  }, [searchTerm, selectedCollector, selectedOnBehalf, selectedCurrentTemple, selectedCurrentCenter, selectedParentTemple, selectedParentCenter, selectedStatus]);

  const resetFilters = () => {
    setSearchTerm('');
    setSelectedCollector('all');
    setSelectedOnBehalf('all');
    setSelectedCurrentTemple('all');
    setSelectedCurrentCenter('all');
    setSelectedParentTemple('all');
    setSelectedParentCenter('all');
    setSelectedStatus('captured');
    setCurrentPage(1);
  };

  const stats = useMemo(() => {
    const total = filteredDonations.reduce((acc, curr) => acc + (parseFloat(curr.amount) || 0), 0);
    const unique = new Set(filteredDonations.map(d => d.donor_email).filter(Boolean)).size;
    return {
      totalAmount: total,
      uniqueDonors: unique,
      avgDonation: filteredDonations.length ? Math.round(total / filteredDonations.length) : 0
    };
  }, [filteredDonations]);

  const filteredBehalfDevotees = useMemo(() => {
    if (!behalfSearchTerm.trim()) return behalfDevotees;
    const q = behalfSearchTerm.toLowerCase().trim();
    return behalfDevotees.filter(d =>
      (d.name || '').toLowerCase().includes(q) ||
      (d.email || '').toLowerCase().includes(q) ||
      (d.phone || '').toLowerCase().includes(q) ||
      (d.center || '').toLowerCase().includes(q) ||
      (d.temple || '').toLowerCase().includes(q)
    );
  }, [behalfDevotees, behalfSearchTerm]);

  const behalfTotalRaised = useMemo(() => {
    return behalfDevotees.reduce((acc, curr) => acc + (parseFloat(curr.total_raised) || 0), 0);
  }, [behalfDevotees]);

  const behalfTotalContributions = useMemo(() => {
    return behalfDevotees.reduce((acc, curr) => acc + (parseInt(curr.donation_count) || 0), 0);
  }, [behalfDevotees]);

  const formatDonationDate = (donation: any) => {
    const raw = donation.created_at || donation.metadata?.timestamp || donation.metadata?.created_at;
    if (!raw) return 'Recently';
    const parsed = new Date(raw);
    if (isNaN(parsed.getTime()) || parsed.getFullYear() <= 1970) return 'Recently';
    return parsed.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  };

  const getDonorPhone = (donation: any) => {
    return donation.donor_mobile || donation.donor_phone || donation.metadata?.donor?.donor_phone || donation.metadata?.donor_phone || donation.phone || '';
  };

  const getCollectorSlug = (donation: any) => {
    const collector = collectors[donation.tag_user_id];
    return (
      collector?.slug ||
      donation.collector_slug ||
      donation.metadata?.collector_slug ||
      donation.metadata?.collector?.slug ||
      ''
    );
  };

  const handleExportCSV = () => {
    if (!filteredDonations.length) {
      alert('No donation records found to export.');
      return;
    }

    const headers = [
      'Donation Date',
      'Transaction ID',
      'Donor Name',
      'Donor Email',
      'Donor Phone',
      'Donor PAN',
      'Donor Address',
      'Collector Name',
      'Collector Slug',
      'On Behalf Of Devotee',
      'Collector Parent Center',
      'Collector Parent Temple',
      'Collector Current Center',
      'Collector Current Temple',
      'Ashram / Category',
      'Amount (INR)',
      'Payment Gateway',
      'Payment Method',
      'Status'
    ];

    const escapeCsv = (val: any) => {
      if (val === null || val === undefined) return '""';
      const str = String(val).replace(/"/g, '""');
      return `"${str}"`;
    };

    const rows = filteredDonations.map(d => {
      const collector = collectors[d.tag_user_id];
      const collectorSlug = getCollectorSlug(d);
      const { parentCenter, parentTemple, currentCenter, currentTemple } = getDonationCenters(d);
      const dateStr = formatDonationDate(d);
      const donorPhone = getDonorPhone(d);

      return [
        escapeCsv(dateStr),
        escapeCsv(d.txnid || d.id),
        escapeCsv(d.donor_name),
        escapeCsv(d.donor_email),
        escapeCsv(donorPhone),
        escapeCsv(d.donor_pan || ''),
        escapeCsv(d.donor_address || d.address || ''),
        escapeCsv(collector?.name || 'System Executive'),
        escapeCsv(collectorSlug),
        escapeCsv(d.on_behalf_of_name || 'Direct / None'),
        escapeCsv(parentCenter),
        escapeCsv(parentTemple),
        escapeCsv(currentCenter),
        escapeCsv(currentTemple),
        escapeCsv(d.ashram || ''),
        escapeCsv(Number(d.amount || 0)),
        escapeCsv(d.payment_gateway || activeGateway),
        escapeCsv(d.payment_method || 'Online'),
        escapeCsv(d.payment_status)
      ].join(',');
    });

    const csvContent = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Donations_Report_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  useEffect(() => {
    fetchPlatformSettings();
    checkUser();
  }, []);

  useEffect(() => {
    fetchData();
    fetchUsersWithoutSlugs();
    loadBehalfDevotees();
    loadBehalfChangeRequests();
  }, []);

  const checkUser = async () => {
    if (!supabase) return;
    const { data: { user } } = await supabase.auth.getUser();
    const { data: { session } } = await supabase.auth.getSession();
    setUser(user);
    setAccessToken(session?.access_token || null);

    if (user) {
      const { data: userData } = await supabase
        .from('users')
        .select('role, can_view_all_donations, hierarchy')
        .eq('id', user.id)
        .single();

      const roles = Array.isArray(userData?.role) ? userData.role : [userData?.role];
      const isSuperAdmin = roles.some((r: any) => Number(r) === 8 || String(r) === 'super_admin');
      const canView = Boolean(
        userData?.can_view_all_donations ||
        userData?.hierarchy?.can_view_all_donations ||
        userData?.hierarchy?.canViewAllDonations
      );

      if (!isSuperAdmin && !canView) {
        router.push('/dashboard');
        return;
      }

      if (!isSuperAdmin && canView) {
        setIsViewOnly(true);
      }
    }
  };

  const fetchPlatformSettings = async () => {
    if (!supabase || isViewOnly) return;
    try {
      const { data } = await supabase
        .from('platform_settings')
        .select('*')
        .eq('id', 'active_payment_gateway')
        .single();

      if (data) {
        const active = String(data.value).replace(/^["']|["']$/g, '');
        const pending = data.pending_value ? String(data.pending_value).replace(/^["']|["']$/g, '') : null;

        setActiveGateway(active || 'razorpay');
        setPendingGateway(pending);
      }
    } catch (err) {
      console.error('Settings fetch error:', err);
    }
  };

  const fetchData = async () => {
    setLoading(true);
    try {
      if (!supabase) return;

      const result = await fetchAllDonations(accessToken || undefined);
      fetchDonationTheme().then((res) => {
        if (res.success && res.theme) {
          setActiveDonationTheme(res.theme);
        }
      }).catch(() => {});

      if (!result.success || !result.donations) {
        throw new Error(result.error || 'Failed to fetch donations');
      }

      if (result.isViewOnly) {
        setIsViewOnly(true);
      }

      const rawDonations = result.donations;
      setDonations(rawDonations);

      let userMap: Record<string, any> = (result as any).collectors || {};
      const centerList = new Set<string>();

      if (!result.collectors || Object.keys(result.collectors).length === 0) {
        const activeCollectorIds = Array.from(new Set(rawDonations.map((d: any) => d.tag_user_id).filter(Boolean)));

        if (activeCollectorIds.length > 0) {
          const { data: userData } = await supabase
            .from('users')
            .select('id, name, donation_slug, parent_center, other_parent_center, parent_temple, other_parent_temple, current_center, other_center, current_temple, other_temple, center')
            .in('id', activeCollectorIds);

          ((userData || []) as any[]).forEach((u: any) => {
            let parentCenter = 'None';
            if (u.parent_center && u.parent_center !== 'None' && u.parent_center !== 'General') {
              parentCenter = u.parent_center === 'Other' && u.other_parent_center ? u.other_parent_center.trim() : u.parent_center.trim();
            }
            let parentTemple = 'None';
            if (u.parent_temple && u.parent_temple !== 'None' && u.parent_temple !== 'General') {
              parentTemple = u.parent_temple === 'Other' && u.other_parent_temple ? u.other_parent_temple.trim() : u.parent_temple.trim();
            }
            let currentCenter = 'None';
            if (u.current_center && u.current_center !== 'None' && u.current_center !== 'General') {
              currentCenter = u.current_center === 'Other' && u.other_center ? u.other_center.trim() : u.current_center.trim();
            } else if (u.center && u.center !== 'None') {
              currentCenter = u.center.trim();
            }
            let currentTemple = 'None';
            if (u.current_temple && u.current_temple !== 'None' && u.current_temple !== 'General') {
              currentTemple = u.current_temple === 'Other' && u.other_temple ? u.other_temple.trim() : u.current_temple.trim();
            }

            userMap[u.id] = {
              name: u.name || 'Unknown',
              slug: u.donation_slug || '',
              parentCenter,
              parentTemple,
              currentCenter,
              currentTemple,
              center: parentCenter !== 'None' ? parentCenter : currentCenter,
              temple: parentTemple !== 'None' ? parentTemple : currentTemple
            };
          });
        }
      }

      Object.values(userMap).forEach((u: any) => {
        if (u.parentCenter && u.parentCenter !== 'None') centerList.add(u.parentCenter);
        if (u.currentCenter && u.currentCenter !== 'None') centerList.add(u.currentCenter);
      });

      setCollectors(userMap);
      setCenters(Array.from(centerList).sort());

      const uniqueTemples = new Set<string>();
      rawDonations.forEach((d: any) => {
        const c = userMap[d.tag_user_id];
        const t = c?.temple || d.temple;
        if (t && t !== 'General' && t !== 'None') uniqueTemples.add(t);
      });
      setTempleList(Array.from(uniqueTemples).sort());

    } catch (err: any) {
      console.error('Fetch error:', err);
      setError(err.message || 'Error loading dashboard data');
    } finally {
      setLoading(false);
    }
  };

  const fetchUsersWithoutSlugs = async () => {
    setLoadingUsers(true);
    try {
      if (!supabase) return;

      const { data, error } = await supabase
        .from('users')
        .select('id, name, email, center, created_at')
        .or('donation_slug.is.null,donation_slug.eq.""')
        .order('created_at', { ascending: false })
        .limit(100);

      if (error) throw error;
      setUsersWithoutSlugs(data || []);
    } catch (err) {
      console.error('Error fetching users without slugs:', err);
    } finally {
      setLoadingUsers(false);
    }
  };

  const loadBehalfDevotees = async () => {
    setLoadingBehalfDevotees(true);
    try {
      const res = await fetchBehalfDevotees();
      if (res.success && res.devotees) {
        setBehalfDevotees(res.devotees);
      } else if (res.error) {
        console.error('Error fetching behalf devotees:', res.error);
      }
    } catch (err: any) {
      console.error('Error in loadBehalfDevotees:', err);
    } finally {
      setLoadingBehalfDevotees(false);
    }
  };

  const loadBehalfChangeRequests = async () => {
    setLoadingChangeRequests(true);
    try {
      const res = await fetchBehalfChangeRequests();
      if (res.success && res.requests) {
        setBehalfChangeRequests(res.requests);
      }
    } catch (err) {
      console.error('Error fetching behalf change requests:', err);
    } finally {
      setLoadingChangeRequests(false);
    }
  };

  const handleApproveChangeRequest = async (userId: string) => {
    setIsProcessingRequest(userId);
    try {
      const res = await approveBehalfChangeRequest(userId);
      if (res.success) {
        setFeedbackNotice({ type: 'success', message: 'Behalf change request approved successfully!' });
        await loadBehalfChangeRequests();
        await loadBehalfDevotees();
      } else {
        setFeedbackNotice({ type: 'error', message: res.error || 'Failed to approve request' });
      }
    } catch (err: any) {
      setFeedbackNotice({ type: 'error', message: err.message || 'Error approving request' });
    } finally {
      setIsProcessingRequest(null);
    }
  };

  const handleRejectChangeRequest = async (userId: string) => {
    if (!confirm('Are you sure you want to reject this behalf change request?')) return;
    setIsProcessingRequest(userId);
    try {
      const res = await rejectBehalfChangeRequest(userId);
      if (res.success) {
        setFeedbackNotice({ type: 'success', message: 'Behalf change request rejected.' });
        await loadBehalfChangeRequests();
      } else {
        setFeedbackNotice({ type: 'error', message: res.error || 'Failed to reject request' });
      }
    } catch (err: any) {
      setFeedbackNotice({ type: 'error', message: err.message || 'Error rejecting request' });
    } finally {
      setIsProcessingRequest(null);
    }
  };

  const handleAdminResetUserBehalf = async (userId: string, userName: string) => {
    if (!confirm(`Are you sure you want to unlock/reset the behalf selection for ${userName}? They will be able to choose afresh.`)) return;
    setIsProcessingRequest(userId);
    try {
      const res = await adminResetUserBehalf(userId);
      if (res.success) {
        setFeedbackNotice({ type: 'success', message: `Behalf selection reset for ${userName}.` });
        await loadBehalfChangeRequests();
      } else {
        setFeedbackNotice({ type: 'error', message: res.error || 'Failed to reset behalf' });
      }
    } catch (err: any) {
      setFeedbackNotice({ type: 'error', message: err.message || 'Error resetting behalf' });
    } finally {
      setIsProcessingRequest(null);
    }
  };

  const handleSearchDevoteeUsers = async (val: string) => {
    setDevoteeSearchQuery(val);
    if (!val || val.trim().length < 2) {
      setDevoteeSearchResults([]);
      return;
    }
    setIsSearchingUsers(true);
    try {
      const res = await searchUsersForBehalf(val.trim());
      if (res.success && res.users) {
        setDevoteeSearchResults(res.users);
      }
    } catch (err) {
      console.error('Error searching users for behalf:', err);
    } finally {
      setIsSearchingUsers(false);
    }
  };

  const handleSelectAndAddDevotee = async (selectedUser: any) => {
    setIsAddingDevotee(true);
    setFeedbackNotice(null);
    try {
      const res = await addBehalfDevotee({
        userId: selectedUser.id,
        name: selectedUser.name || 'Devotee',
        email: selectedUser.email || undefined,
        phone: selectedUser.phone || undefined,
        center: selectedUser.current_center || selectedUser.center || selectedUser.parent_center || undefined,
        temple: selectedUser.current_temple || selectedUser.parent_temple || undefined,
      });

      if (!res.success) {
        setFeedbackNotice({ type: 'error', message: res.error || 'Failed to add devotee' });
      } else {
        setFeedbackNotice({ type: 'success', message: `${selectedUser.name} added to Behalf Collection list!` });
        await loadBehalfDevotees();
        setIsAddDevoteeModalOpen(false);
        setDevoteeSearchQuery('');
        setDevoteeSearchResults([]);
      }
    } catch (err: any) {
      setFeedbackNotice({ type: 'error', message: err.message || 'Error adding devotee' });
    } finally {
      setIsAddingDevotee(false);
    }
  };

  const handleManualAddDevotee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualDevoteeForm.name.trim()) {
      alert('Devotee name is required');
      return;
    }
    setIsAddingDevotee(true);
    setFeedbackNotice(null);
    try {
      const res = await addBehalfDevotee({
        name: manualDevoteeForm.name.trim(),
        email: manualDevoteeForm.email.trim() || undefined,
        phone: manualDevoteeForm.phone.trim() || undefined,
        center: manualDevoteeForm.center.trim() || undefined,
        temple: manualDevoteeForm.temple.trim() || undefined,
      });

      if (!res.success) {
        setFeedbackNotice({ type: 'error', message: res.error || 'Failed to add devotee' });
      } else {
        setFeedbackNotice({ type: 'success', message: `${manualDevoteeForm.name} added to Behalf Collection list!` });
        await loadBehalfDevotees();
        setIsAddDevoteeModalOpen(false);
        setManualDevoteeForm({ name: '', email: '', phone: '', center: '', temple: '' });
      }
    } catch (err: any) {
      setFeedbackNotice({ type: 'error', message: err.message || 'Error adding devotee' });
    } finally {
      setIsAddingDevotee(false);
    }
  };

  const handleToggleDevoteeStatus = async (id: string, currentStatus: boolean) => {
    try {
      // Optimistic update
      setBehalfDevotees(prev => prev.map(d => d.id === id ? { ...d, is_active: !currentStatus } : d));
      const res = await toggleBehalfDevoteeStatus(id, !currentStatus);
      if (!res.success) {
        alert(res.error || 'Failed to update devotee status');
        await loadBehalfDevotees();
      }
    } catch (err) {
      console.error('Error toggling status:', err);
      await loadBehalfDevotees();
    }
  };

  const handleDeleteDevotee = async (id: string, name: string) => {
    if (!confirm(`Are you sure you want to remove ${name} from the Behalf Devotees list?`)) return;
    try {
      setBehalfDevotees(prev => prev.filter(d => d.id !== id));
      const res = await deleteBehalfDevotee(id);
      if (!res.success) {
        alert(res.error || 'Failed to delete devotee');
        await loadBehalfDevotees();
      }
    } catch (err) {
      console.error('Error deleting devotee:', err);
      await loadBehalfDevotees();
    }
  };

  const handleGatewayToggleRequest = (gateway: string) => {
    if (gateway === activeGateway) return;
    setSelectedGateway(gateway);
    setModalOpen(true);
  };

  const handleConfirmGatewayChange = async () => {
    if (!selectedGateway || !user) return;
    setIsToggling(true);

    try {
      const response = await fetch('/api/donations/request-gateway-change', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nextGateway: selectedGateway, userId: user.id })
      });

      const result = await response.json();
      if (result.success) {
        setPendingGateway(selectedGateway);
        setModalOpen(false);
      } else {
        alert(result.error || 'Failed to request gateway change');
      }
    } catch (err) {
      alert('Network error. Please check your connection.');
    } finally {
      setIsToggling(false);
    }
  };

  const handleCancelRequest = async () => {
    if (!confirm('Are you sure you want to cancel the pending gateway change?')) return;
    setIsToggling(true);

    try {
      const response = await fetch('/api/donations/cancel-gateway-change', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: user?.id })
      });

      const result = await response.json();
      if (result.success) {
        setPendingGateway(null);
        await fetchPlatformSettings();
      } else {
        alert(result.error || 'Failed to cancel request');
      }
    } catch (err) {
      alert('Network error.');
    } finally {
      setIsToggling(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FDFCF8] p-3 sm:p-5 lg:p-6 pb-20 space-y-5">
      {/* Header & Stats Banner - Voicegurukul Warm Light Theme */}
      <div className="bg-white rounded-2xl sm:rounded-3xl p-5 sm:p-6 border border-gray-100 shadow-xl shadow-gray-200/50 relative overflow-hidden">
        <div className="relative z-10 flex flex-col lg:flex-row justify-between lg:items-center gap-5">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2.5">
              <div className="p-2 sm:p-2.5 bg-orange-50 rounded-xl border border-orange-100">
                <ShieldCheck className="w-5 h-5 sm:w-6 sm:h-6 text-orange-600" />
              </div>
              <h1 className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight">Global Donation Audit</h1>
            </div>
            <p className="text-gray-500 text-xs font-semibold max-w-sm">Centralized oversight of all platform contributions and user attribution</p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="bg-orange-50/70 backdrop-blur-md rounded-xl sm:rounded-2xl px-4 py-3 border border-orange-100 min-w-[130px] sm:min-w-[150px]">
              <p className="text-[10px] font-extrabold text-orange-700 uppercase tracking-wider mb-0.5">Total Collected</p>
              <div className="flex items-baseline gap-0.5">
                <span className="text-xl sm:text-2xl font-black text-gray-900">₹{stats.totalAmount.toLocaleString('en-IN')}</span>
              </div>
            </div>
            <div className="bg-emerald-50/70 backdrop-blur-md rounded-xl sm:rounded-2xl px-4 py-3 border border-emerald-100 min-w-[100px] sm:min-w-[120px]">
              <p className="text-[10px] font-extrabold text-emerald-700 uppercase tracking-wider mb-0.5">Unique Donors</p>
              <span className="text-xl sm:text-2xl font-black text-gray-900">{stats.uniqueDonors}</span>
            </div>

            {isViewOnly ? (
              <div className="px-4 py-3 bg-amber-50/80 border border-amber-200/90 rounded-2xl flex items-center gap-2.5 text-amber-900">
                <ShieldCheck className="w-5 h-5 text-amber-600 shrink-0" />
                <div>
                  <span className="text-[10px] font-black uppercase tracking-wider block text-amber-950">Auditor Access</span>
                  <span className="text-[11px] text-amber-800 font-semibold">View-Only Logs</span>
                </div>
              </div>
            ) : (
              <>
                <div className="h-12 w-px bg-gray-200 mx-2 hidden lg:block" />

                <div className="flex flex-col gap-1.5 w-full sm:w-auto">
                  <div className="bg-gray-100/80 p-1 sm:p-1.5 rounded-2xl border border-gray-200/80 flex items-center gap-1.5">
                    <button
                      disabled={activeGateway === 'razorpay' || !!pendingGateway}
                      onClick={() => handleGatewayToggleRequest('razorpay')}
                      className={`px-4 py-2 sm:px-5 sm:py-2.5 rounded-xl font-bold flex items-center gap-2 transition-all ${activeGateway === 'razorpay'
                          ? 'bg-orange-600 text-white shadow-md shadow-orange-600/20'
                          : 'text-gray-600 hover:text-gray-900 disabled:opacity-40 cursor-not-allowed'
                        }`}
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      <span className="text-[11px] uppercase tracking-wider">Razorpay</span>
                    </button>
                    <button
                      disabled={activeGateway === 'easebuzz' || !!pendingGateway}
                      onClick={() => handleGatewayToggleRequest('easebuzz')}
                      className={`px-4 py-2 sm:px-5 sm:py-2.5 rounded-xl font-bold flex items-center gap-2 transition-all ${activeGateway === 'easebuzz'
                          ? 'bg-orange-600 text-white shadow-md shadow-orange-600/20'
                          : 'text-gray-600 hover:text-gray-900 disabled:opacity-40 cursor-not-allowed'
                        }`}
                    >
                      <Zap className="w-3.5 h-3.5" />
                      <span className="text-[11px] uppercase tracking-wider">Easebuzz</span>
                      {activeGateway === 'easebuzz' && <span className="text-[8px] bg-white/20 px-1 py-0.5 rounded text-white animate-pulse">LIVE</span>}
                    </button>
                  </div>

                  {pendingGateway && (
                    <div className="flex items-center gap-2 px-3 py-1.5 bg-amber-50 border border-amber-200 rounded-xl">
                      <motion.div animate={{ rotate: 360 }} transition={{ duration: 4, repeat: Infinity, ease: "linear" }}>
                        <Clock className="w-3 h-3 text-amber-600" />
                      </motion.div>
                      <span className="text-[9px] font-bold uppercase tracking-tight text-amber-700">
                        Switching to {pendingGateway.toUpperCase()} awaiting approval
                      </span>
                      <button
                        disabled={isToggling}
                        onClick={handleCancelRequest}
                        className="ml-auto p-0.5 hover:bg-rose-100 rounded transition-colors group"
                      >
                        <X className="w-3 h-3 text-rose-500 group-hover:scale-110 transition-transform" />
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        <div className="absolute top-[-10%] right-[-5%] w-64 h-64 bg-orange-500/5 rounded-full blur-[80px] pointer-events-none" />
        <div className="absolute bottom-[-20%] left-[-5%] w-80 h-80 bg-amber-500/5 rounded-full blur-[100px] pointer-events-none" />
      </div>

      {/* View-Only Mode Banner */}
      {isViewOnly && (
        <div className="bg-amber-50/90 border border-amber-200/90 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-amber-900 shadow-sm animate-in fade-in duration-300">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-100 flex items-center justify-center text-amber-700 shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-xs font-black uppercase tracking-wider text-amber-950">Donation Logs (View-Only Mode)</h4>
              <p className="text-xs text-amber-800 font-medium mt-0.5">
                You have authorized view access to all donation transactions and devotee behalf collection names. Administrative controls are locked.
              </p>
            </div>
          </div>
          <span className="self-start sm:self-center px-3 py-1 bg-amber-200/70 text-amber-950 text-[10px] font-black uppercase tracking-widest rounded-full shrink-0">
            Read Only
          </span>
        </div>
      )}

      {/* Primary Tab Switcher - Clean & Scrollbar-free */}
      <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-gray-200/80 shadow-sm w-full sm:w-fit overflow-x-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
        <button
          onClick={() => setActiveTab('donations')}
          className={`px-4 sm:px-5 py-2 sm:py-2.5 rounded-lg font-bold text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2 whitespace-nowrap ${activeTab === 'donations'
              ? 'bg-orange-600 text-white shadow-sm'
              : 'text-gray-600 hover:text-gray-900 hover:bg-gray-50'
            }`}
        >
          <CreditCard className="w-3.5 h-3.5" />
          Live Audit Log
        </button>
        <button
          onClick={() => setActiveTab('behalf-list')}
          className={`px-4 sm:px-5 py-2 sm:py-2.5 rounded-lg font-bold text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2 relative whitespace-nowrap ${activeTab === 'behalf-list'
              ? 'bg-orange-600 text-white shadow-sm'
              : 'text-gray-600 hover:text-gray-900 hover:bg-gray-50'
            }`}
        >
          <HeartHandshake className="w-3.5 h-3.5" />
          Behalf Name List
          {behalfDevotees.length > 0 && (
            <span className={`w-4 h-4 text-[9px] flex items-center justify-center rounded-full ml-1 ${activeTab === 'behalf-list' ? 'bg-white text-orange-600 font-black' : 'bg-orange-100 text-orange-800 font-bold'
              }`}>
              {behalfDevotees.length}
            </span>
          )}
        </button>
        {!isViewOnly && (
          <button
            onClick={() => setActiveTab('missing-links')}
            className={`px-4 sm:px-5 py-2 sm:py-2.5 rounded-lg font-bold text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2 relative whitespace-nowrap ${activeTab === 'missing-links'
                ? 'bg-orange-600 text-white shadow-sm'
                : 'text-gray-600 hover:text-gray-900 hover:bg-gray-50'
              }`}
          >
            <Users className="w-3.5 h-3.5" />
            Collectors without Links
            {usersWithoutSlugs.length > 0 && (
              <span className="w-4 h-4 bg-rose-600 text-white text-[9px] flex items-center justify-center rounded-full ml-1">
                {usersWithoutSlugs.length}
              </span>
            )}
          </button>
        )}
        {!isViewOnly && (
          <button
            onClick={() => setActiveTab('theme')}
            className={`px-4 sm:px-5 py-2 sm:py-2.5 rounded-lg font-bold text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2 relative whitespace-nowrap ${activeTab === 'theme'
                ? 'bg-orange-600 text-white shadow-sm'
                : 'text-gray-600 hover:text-gray-900 hover:bg-gray-50'
              }`}
          >
            <Palette className="w-3.5 h-3.5" />
            Campaign Theme
          </button>
        )}
      </div>

      {activeTab === 'donations' && (
        <>
          {error && (
            <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl flex items-center gap-3">
              <XCircle className="w-5 h-5 text-rose-500" />
              <p className="text-rose-700 font-bold text-xs tracking-tight">{error}</p>
              <button onClick={() => fetchData()} className="ml-auto px-4 py-1.5 bg-rose-600 text-white rounded-lg text-[10px] font-bold uppercase tracking-wider hover:bg-rose-700 transition-colors">Retry</button>
            </div>
          )}

          {/* Main Content Filters & Search */}
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2.5">
            <div className="flex items-center gap-1.5 bg-white p-1 rounded-xl border border-gray-200/80 shadow-sm">
              <button
                onClick={() => setView('grid')}
                className={`p-2 rounded-lg transition-all ${view === 'grid' ? 'bg-orange-50 text-orange-600 shadow-inner' : 'text-gray-400 hover:text-gray-600'}`}
                title="Grid View"
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
              <button
                onClick={() => setView('table')}
                className={`p-2 rounded-lg transition-all ${view === 'table' ? 'bg-orange-50 text-orange-600 shadow-inner' : 'text-gray-400 hover:text-gray-600'}`}
                title="Table View"
              >
                <List className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto flex-1 sm:justify-end">
              <div className="relative flex-1 sm:max-w-xs group">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 group-focus-within:text-orange-500 transition-colors" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => {
                    setSearchTerm(e.target.value);
                    setCurrentPage(1);
                  }}
                  placeholder="Search donor, collector, PAN, TRX ID..."
                  className="w-full bg-white border border-gray-200 rounded-xl pl-9 pr-3 py-2 text-xs font-semibold text-gray-800 outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100 transition-all placeholder:text-gray-400 shadow-sm"
                />
              </div>

              <div className="relative group">
                <select
                  value={selectedStatus}
                  onChange={(e) => {
                    setSelectedStatus(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold text-gray-700 outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100 transition-all appearance-none cursor-pointer pr-7 shadow-sm"
                >
                  <option value="all">All Statuses</option>
                  <option value="captured">Successful</option>
                  <option value="pending">Pending</option>
                  <option value="failed">Failed / Cancelled</option>
                </select>
                <CheckCircle2 className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3 h-3 text-gray-400 pointer-events-none" />
              </div>

              {activeFiltersCount > 0 && (
                <button
                  onClick={resetFilters}
                  className="flex items-center gap-1.5 px-3 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold rounded-xl transition-all shadow-sm active:scale-95"
                  title="Reset all filters"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-gray-500" />
                  <span>Reset ({activeFiltersCount})</span>
                </button>
              )}

              <button
                onClick={handleExportCSV}
                className="flex items-center justify-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white rounded-xl active:scale-95 transition-all shadow-md shadow-emerald-600/20"
                title="Download CSV Audit Report"
              >
                <Download className="w-3.5 h-3.5" />
                Export
              </button>
            </div>
          </div>

          {/* Dedicated Hierarchy & Collector Filter Bar (Separate spaces for Current and Parent) */}
          <div className="bg-white rounded-2xl border border-gray-200/80 p-3 shadow-md shadow-gray-100/60 mb-4 flex flex-col xl:flex-row items-stretch xl:items-center justify-between gap-3">
            {/* 1. Collector Current Section (Blue Theme) */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2 flex-1 p-2 rounded-xl bg-blue-50/40 border border-blue-100">
              <span className="flex items-center gap-1.5 px-2.5 py-1 bg-blue-100/80 border border-blue-200/80 rounded-lg text-blue-800 text-[10px] font-black uppercase tracking-wider shrink-0 whitespace-nowrap">
                <span className="w-1.5 h-1.5 rounded-full bg-blue-600"></span>
                Collector Current
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full">
                <div className="relative group">
                  <select
                    value={selectedCurrentTemple}
                    onChange={(e) => {
                      setSelectedCurrentTemple(e.target.value);
                      setSelectedCurrentCenter('all');
                      setCurrentPage(1);
                    }}
                    className="w-full bg-white border border-blue-200 rounded-xl px-3 py-1.5 text-xs font-semibold text-blue-950 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 transition-all appearance-none cursor-pointer pr-7 shadow-sm"
                  >
                    <option value="all">All Current Temples</option>
                    {availableCurrentTemples.map(temple => (
                      <option key={temple} value={temple}>{temple}</option>
                    ))}
                  </select>
                  <Filter className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3 h-3 text-blue-400 pointer-events-none" />
                </div>

                <div className="relative group">
                  <select
                    value={selectedCurrentCenter}
                    onChange={(e) => {
                      setSelectedCurrentCenter(e.target.value);
                      setCurrentPage(1);
                    }}
                    className="w-full bg-white border border-blue-200 rounded-xl px-3 py-1.5 text-xs font-semibold text-blue-950 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 transition-all appearance-none cursor-pointer pr-7 shadow-sm"
                  >
                    <option value="all">All Current Centers</option>
                    {availableCurrentCenters.map(center => (
                      <option key={center} value={center}>{center}</option>
                    ))}
                  </select>
                  <MapPin className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3 h-3 text-blue-400 pointer-events-none" />
                </div>
              </div>
            </div>

            {/* 2. Collector Parent Section (Orange Theme) */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2 flex-1 p-2 rounded-xl bg-orange-50/40 border border-orange-100">
              <span className="flex items-center gap-1.5 px-2.5 py-1 bg-orange-100/80 border border-orange-200/80 rounded-lg text-orange-800 text-[10px] font-black uppercase tracking-wider shrink-0 whitespace-nowrap">
                <span className="w-1.5 h-1.5 rounded-full bg-orange-600"></span>
                Collector Parent
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full">
                <div className="relative group">
                  <select
                    value={selectedParentTemple}
                    onChange={(e) => {
                      setSelectedParentTemple(e.target.value);
                      setSelectedParentCenter('all');
                      setCurrentPage(1);
                    }}
                    className="w-full bg-white border border-orange-200 rounded-xl px-3 py-1.5 text-xs font-semibold text-orange-950 outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100 transition-all appearance-none cursor-pointer pr-7 shadow-sm"
                  >
                    <option value="all">All Parent Temples</option>
                    {availableParentTemples.map(temple => (
                      <option key={temple} value={temple}>{temple}</option>
                    ))}
                  </select>
                  <Filter className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3 h-3 text-orange-400 pointer-events-none" />
                </div>

                <div className="relative group">
                  <select
                    value={selectedParentCenter}
                    onChange={(e) => {
                      setSelectedParentCenter(e.target.value);
                      setCurrentPage(1);
                    }}
                    className="w-full bg-white border border-orange-200 rounded-xl px-3 py-1.5 text-xs font-semibold text-orange-950 outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100 transition-all appearance-none cursor-pointer pr-7 shadow-sm"
                  >
                    <option value="all">All Parent Centers</option>
                    {availableParentCenters.map(center => (
                      <option key={center} value={center}>{center}</option>
                    ))}
                  </select>
                  <MapPin className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3 h-3 text-orange-400 pointer-events-none" />
                </div>
              </div>
            </div>

            {/* 3. Collector Section */}
            <div className="flex items-center gap-2 xl:w-52 shrink-0 p-2 rounded-xl bg-gray-50 border border-gray-100">
              <div className="relative group w-full">
                <select
                  value={selectedCollector}
                  onChange={(e) => {
                    setSelectedCollector(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full bg-white border border-gray-200 rounded-xl px-3 py-1.5 text-xs font-semibold text-gray-800 outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100 transition-all appearance-none cursor-pointer pr-7 shadow-sm"
                >
                  <option value="all">All Collectors</option>
                  {availableCollectors.map(c => (
                    <option key={c.id} value={c.id}>{c.name}{c.slug ? ` (@${c.slug})` : ''}</option>
                  ))}
                </select>
                <UserCheck className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3 h-3 text-gray-400 pointer-events-none" />
              </div>
            </div>

            {/* 4. On Behalf Of Section */}
            <div className="flex items-center gap-2 xl:w-52 shrink-0 p-2 rounded-xl bg-purple-50/50 border border-purple-100">
              <div className="relative group w-full">
                <select
                  value={selectedOnBehalf}
                  onChange={(e) => {
                    setSelectedOnBehalf(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full bg-white border border-purple-200 rounded-xl px-3 py-1.5 text-xs font-semibold text-purple-950 outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-100 transition-all appearance-none cursor-pointer pr-7 shadow-sm"
                >
                  <option value="all">All Behalf / Direct</option>
                  <option value="direct">Direct Only (No Behalf)</option>
                  <option value="any_behalf">Any On Behalf</option>
                  {behalfDevotees.map(d => (
                    <option key={d.id} value={d.id}>Behalf: {d.name}</option>
                  ))}
                </select>
                <HeartHandshake className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3 h-3 text-purple-500 pointer-events-none" />
              </div>
            </div>
          </div>

          {/* Audit View - Table or Grid */}
          {view === 'table' ? (
            <div className="bg-white rounded-2xl border border-gray-200/80 shadow-xl shadow-gray-200/40 overflow-hidden flex flex-col">
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-gray-100 bg-gray-50/80">
                      <th className="px-5 py-3 text-[10px] font-extrabold text-gray-500 uppercase tracking-wider whitespace-nowrap">Collector</th>
                      <th className="px-5 py-3 text-[10px] font-extrabold text-purple-700 uppercase tracking-wider whitespace-nowrap">
                        <span className="flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-purple-500"></span> On Behalf Of
                        </span>
                      </th>
                      <th className="px-5 py-3 text-[10px] font-extrabold text-orange-600 uppercase tracking-wider whitespace-nowrap">
                        <span className="flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-orange-500"></span> Collector Parent
                        </span>
                      </th>
                      <th className="px-5 py-3 text-[10px] font-extrabold text-blue-600 uppercase tracking-wider whitespace-nowrap">
                        <span className="flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span> Collector Current
                        </span>
                      </th>
                      <th className="px-5 py-3 text-[10px] font-extrabold text-gray-500 uppercase tracking-wider whitespace-nowrap">Donor Details</th>
                      <th className="px-5 py-3 text-[10px] font-extrabold text-gray-500 uppercase tracking-wider text-right whitespace-nowrap">Amount</th>
                      <th className="px-5 py-3 text-[10px] font-extrabold text-gray-500 uppercase tracking-wider whitespace-nowrap">Trx ID</th>
                      <th className="px-5 py-3 text-[10px] font-extrabold text-gray-500 uppercase tracking-wider whitespace-nowrap">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {filteredDonations.slice((currentPage - 1) * pageSize, currentPage * pageSize).map((donation) => {
                      const collector = collectors[donation.tag_user_id];
                      const collectorSlug = getCollectorSlug(donation);
                      const { parentCenter, parentTemple, currentCenter, currentTemple } = getDonationCenters(donation);
                      const donorPhone = getDonorPhone(donation);

                      return (
                        <tr key={donation.id} className="hover:bg-orange-50/20 transition-colors group">
                          {/* 1. Collector Identity */}
                          <td className="px-5 py-3.5">
                            <div className="flex flex-col gap-1 min-w-[140px]">
                              <div className="flex items-center gap-1.5">
                                <UserCheck className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                                <span className="text-gray-900 font-bold text-xs tracking-tight truncate">
                                  {collector?.name || 'System Executive'}
                                </span>
                              </div>
                              {collectorSlug ? (
                                <span className="font-mono text-[9px] text-orange-800 font-bold bg-orange-50 px-1.5 py-0.5 rounded border border-orange-200/80 w-fit truncate">
                                  @{collectorSlug}
                                </span>
                              ) : (
                                <span className="text-[9px] text-gray-400 italic">No Slug</span>
                              )}
                              {donation.ashram && (
                                <span className="text-[9px] font-semibold text-gray-600 bg-gray-100 px-2 py-0.5 rounded border border-gray-200 w-fit truncate">
                                  {donation.ashram}
                                </span>
                              )}
                            </div>
                          </td>

                          {/* 2. On Behalf Of Column */}
                          <td className="px-5 py-3.5">
                            {donation.on_behalf_of_name ? (
                              <div className="flex flex-col gap-1 min-w-[130px]">
                                <span className="font-bold text-[10px] text-purple-900 bg-purple-50 border border-purple-200/90 px-2 py-0.5 rounded-md flex items-center gap-1.5 w-fit whitespace-nowrap shadow-sm">
                                  <HeartHandshake className="w-3 h-3 text-purple-600 shrink-0" />
                                  {donation.on_behalf_of_name}
                                </span>
                                <span className="text-[8px] font-bold text-purple-600 tracking-wider uppercase pl-0.5">Authorized Behalf</span>
                              </div>
                            ) : (
                              <span className="text-[10px] text-gray-400 font-medium italic">Direct (None)</span>
                            )}
                          </td>

                          {/* 3. Collector Parent Column */}
                          <td className="px-5 py-3.5">
                            <div className="flex flex-col gap-1 min-w-[140px]">
                              <span className={`font-bold text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-md w-fit whitespace-nowrap ${parentCenter === 'None'
                                  ? 'text-gray-400 bg-gray-50 border border-gray-200'
                                  : 'text-orange-800 bg-orange-50 border border-orange-200/80 font-bold'
                                }`}>
                                {parentCenter}
                              </span>
                              {parentTemple && parentTemple !== 'None' ? (
                                <span className="text-stone-700 font-bold text-[9px] uppercase tracking-wider px-1.5 py-0.5 bg-stone-100 border border-stone-200/80 rounded-md w-fit whitespace-nowrap">
                                  {parentTemple}
                                </span>
                              ) : (
                                <span className="text-[9px] text-gray-400 italic">No Temple</span>
                              )}
                            </div>
                          </td>

                          {/* 3. Collector Current Column */}
                          <td className="px-5 py-3.5">
                            <div className="flex flex-col gap-1 min-w-[140px]">
                              <span className={`font-bold text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-md w-fit whitespace-nowrap ${currentCenter === 'None'
                                  ? 'text-gray-400 bg-gray-50 border border-gray-200'
                                  : 'text-blue-800 bg-blue-50 border border-blue-200/80 font-bold'
                                }`}>
                                {currentCenter}
                              </span>
                              {currentTemple && currentTemple !== 'None' ? (
                                <span className="text-sky-800 font-bold text-[9px] uppercase tracking-wider px-1.5 py-0.5 bg-sky-50 border border-sky-200/80 rounded-md w-fit whitespace-nowrap">
                                  {currentTemple}
                                </span>
                              ) : (
                                <span className="text-[9px] text-gray-400 italic">No Temple</span>
                              )}
                            </div>
                          </td>

                          {/* 4. Donor Details */}
                          <td className="px-5 py-3.5">
                            <div className="flex items-center gap-2.5 min-w-[190px]">
                              <div className="w-8 h-8 rounded-lg bg-orange-50 flex items-center justify-center text-xs font-bold text-orange-700 border border-orange-200/80 shrink-0">
                                {donation.donor_name ? donation.donor_name.charAt(0).toUpperCase() : 'D'}
                              </div>
                              <div className="flex flex-col min-w-0">
                                <span className="text-gray-900 font-bold text-xs truncate">{donation.donor_name}</span>
                                <span className="text-[10px] text-gray-500 truncate flex items-center gap-1 font-medium">
                                  <Mail className="w-2.5 h-2.5 text-gray-400 shrink-0" />
                                  {donation.donor_email}
                                </span>
                                {donorPhone && (
                                  <span className="text-[10px] text-gray-600 truncate flex items-center gap-1 font-semibold mt-0.5">
                                    <Phone className="w-2.5 h-2.5 text-emerald-600 shrink-0" />
                                    {donorPhone}
                                  </span>
                                )}
                                {(donation.donor_address || donation.donor_pan) && (
                                  <div className="flex gap-1.5 mt-0.5">
                                    {donation.donor_pan && (
                                      <span className="text-[8px] font-bold bg-amber-50 text-amber-800 px-1.5 py-0.5 rounded border border-amber-200 flex items-center shrink-0">
                                        PAN: {donation.donor_pan}
                                      </span>
                                    )}
                                    {donation.donor_address && (
                                      <span className="text-[8px] font-medium bg-stone-100 text-stone-700 px-1.5 py-0.5 rounded border border-stone-200 truncate max-w-[90px]">
                                        {donation.donor_address}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>

                          {/* 5. Amount */}
                          <td className="px-5 py-3.5 text-right">
                            <div className="flex flex-col items-end gap-0.5">
                              <div className="flex items-center gap-0.5 text-gray-900 font-black text-sm sm:text-base">
                                <IndianRupee className="w-3 h-3 text-orange-600" />
                                {Number(donation.amount || 0).toLocaleString('en-IN')}
                              </div>
                              <span className="text-[9px] font-bold uppercase tracking-wider text-gray-400">
                                {donation.payment_method || 'Razorpay'}
                              </span>
                            </div>
                          </td>

                          {/* 6. Trx ID */}
                          <td className="px-5 py-3.5">
                            <div className="flex flex-col gap-0.5">
                              <span className="text-gray-700 font-mono text-[10px] tracking-tight truncate max-w-[140px]" title={donation.txnid}>
                                {donation.txnid}
                              </span>
                              <div className="flex items-center gap-1.5 text-gray-400">
                                <Clock className="w-2.5 h-2.5" />
                                <span className="text-[10px] font-medium text-gray-500">
                                  {formatDonationDate(donation)}
                                </span>
                              </div>
                            </div>
                          </td>

                          {/* 7. Status */}
                          <td className="px-5 py-3.5">
                            <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border w-fit ${donation.payment_status === 'captured' || donation.payment_status === 'success'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-amber-50 text-amber-700 border-amber-200'
                              }`}>
                              <CheckCircle2 className="w-3 h-3" />
                              <span className="text-[9px] font-bold uppercase tracking-wider">{donation.payment_status}</span>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card List */}
              <div className="md:hidden divide-y divide-gray-100">
                {filteredDonations.slice((currentPage - 1) * pageSize, currentPage * pageSize).map((donation) => {
                  const collector = collectors[donation.tag_user_id];
                  const collectorSlug = getCollectorSlug(donation);
                  const { parentCenter, parentTemple, currentCenter, currentTemple } = getDonationCenters(donation);
                  const donorPhone = getDonorPhone(donation);

                  return (
                    <div key={donation.id} className="p-4 space-y-3 hover:bg-orange-50/20 transition-colors">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-orange-50 flex items-center justify-center text-xs font-bold text-orange-700 border border-orange-200/80 shrink-0 shadow-sm">
                            {donation.donor_name ? donation.donor_name.charAt(0).toUpperCase() : 'D'}
                          </div>
                          <div className="min-w-0">
                            <p className="text-gray-900 font-bold text-xs truncate tracking-tight">{donation.donor_name}</p>
                            <p className="text-[10px] text-gray-500 truncate flex items-center gap-1 font-medium">
                              <Mail className="w-2.5 h-2.5 text-gray-400 shrink-0" /> {donation.donor_email}
                            </p>
                            {donorPhone && (
                              <p className="text-[10px] text-gray-600 truncate flex items-center gap-1 font-semibold mt-0.5">
                                <Phone className="w-2.5 h-2.5 text-emerald-600 shrink-0" /> {donorPhone}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="text-gray-900 font-black text-sm">₹{Number(donation.amount || 0).toLocaleString('en-IN')}</p>
                          <div className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[8px] font-bold uppercase mt-0.5 ${donation.payment_status === 'captured' || donation.payment_status === 'success'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-amber-50 text-amber-700 border-amber-200'
                            }`}>
                            <CheckCircle2 className="w-2 h-2" />
                            {donation.payment_status}
                          </div>
                        </div>
                      </div>

                      {/* Collector info banner */}
                      <div className="flex items-center gap-1.5 flex-wrap bg-gray-50/80 p-2 rounded-xl border border-gray-100">
                        <UserCheck className="w-3 h-3 text-orange-600 shrink-0" />
                        <span className="text-[10px] font-bold text-gray-800 tracking-tight">
                          {collector?.name || 'System Executive'}
                        </span>
                        {collectorSlug ? (
                          <span className="font-mono text-[9px] text-orange-800 font-bold bg-orange-50 px-1.5 py-0.5 rounded border border-orange-200/80">
                            @{collectorSlug}
                          </span>
                        ) : (
                          <span className="text-[8.5px] text-gray-400 italic">No Slug</span>
                        )}
                        {donation.ashram && (
                          <span className="text-[8.5px] font-semibold text-gray-600 bg-white px-1.5 py-0.5 rounded border border-gray-200 ml-auto">
                            {donation.ashram}
                          </span>
                        )}
                      </div>

                      {donation.on_behalf_of_name && (
                        <div className="flex items-center gap-1.5 bg-purple-50 p-2 rounded-xl border border-purple-200">
                          <HeartHandshake className="w-3 h-3 text-purple-600 shrink-0" />
                          <span className="text-[10px] font-bold text-purple-900 tracking-tight">
                            On Behalf Of: {donation.on_behalf_of_name}
                          </span>
                        </div>
                      )}

                      {/* Separate spaces for Collector Parent and Collector Current */}
                      <div className="grid grid-cols-2 gap-2">
                        <div className="p-2.5 rounded-xl bg-orange-50/70 border border-orange-200/80 flex flex-col gap-0.5">
                          <span className="text-[8px] font-black uppercase tracking-wider text-orange-700 flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-orange-500"></span> Collector Parent
                          </span>
                          <span className="font-bold text-[10px] text-orange-950 truncate">{parentCenter}</span>
                          <span className="text-[9px] text-stone-600 truncate">{parentTemple !== 'None' ? parentTemple : 'No Temple'}</span>
                        </div>
                        <div className="p-2.5 rounded-xl bg-blue-50/70 border border-blue-200/80 flex flex-col gap-0.5">
                          <span className="text-[8px] font-black uppercase tracking-wider text-blue-700 flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span> Collector Current
                          </span>
                          <span className="font-bold text-[10px] text-blue-950 truncate">{currentCenter}</span>
                          <span className="text-[9px] text-sky-700 truncate">{currentTemple !== 'None' ? currentTemple : 'No Temple'}</span>
                        </div>
                      </div>
                      <div className="pt-2 border-t border-gray-100 flex justify-between items-center text-[9px] text-gray-500">
                        <span className="font-mono truncate max-w-[140px] text-gray-600">{donation.txnid}</span>
                        <span className="text-[9px] font-medium text-gray-500 flex items-center gap-1">
                          <Clock className="w-2.5 h-2.5" /> {formatDonationDate(donation)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredDonations.slice((currentPage - 1) * pageSize, currentPage * pageSize).map((donation) => {
                const collector = collectors[donation.tag_user_id];
                const collectorSlug = getCollectorSlug(donation);
                const { parentCenter, parentTemple, currentCenter, currentTemple } = getDonationCenters(donation);
                const donorPhone = getDonorPhone(donation);

                return (
                  <div key={donation.id} className="bg-white rounded-2xl p-5 border border-gray-100 shadow-md hover:border-orange-200 hover:shadow-lg transition-all group flex flex-col justify-between">
                    <div>
                      <div className="flex justify-between items-start mb-4">
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-orange-700 font-bold text-[9px] uppercase tracking-wider px-1.5 py-0.5 bg-orange-50 border border-orange-200/70 rounded">Collector</span>
                            {collectorSlug && (
                              <span className="font-mono text-[9px] text-orange-800 font-bold bg-orange-50 px-1.5 py-0.5 rounded border border-orange-200/80 truncate">
                                @{collectorSlug}
                              </span>
                            )}
                            {donation.ashram && (
                              <span className="text-gray-600 font-semibold text-[9px] bg-gray-100 px-1.5 py-0.5 rounded border border-gray-200 truncate max-w-[130px]">
                                {donation.ashram}
                              </span>
                            )}
                          </div>
                          <h3 className="text-gray-900 font-bold text-sm tracking-tight truncate">{collector?.name || 'System Executive'}</h3>
                        </div>
                        <div className="p-2.5 bg-orange-50 rounded-xl border border-orange-100 shadow-inner group-hover:bg-orange-100/60 transition-all shrink-0">
                          <IndianRupee className="w-4 h-4 text-orange-600" />
                        </div>
                      </div>

                      {/* Separate spaces for Collector Parent and Collector Current */}
                      <div className="grid grid-cols-2 gap-2 mb-4">
                        <div className="p-2 rounded-xl bg-orange-50/70 border border-orange-200/80 flex flex-col gap-0.5">
                          <span className="text-[8px] font-black uppercase tracking-wider text-orange-700 flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-orange-500"></span> Collector Parent
                          </span>
                          <span className="font-bold text-[10px] text-orange-950 truncate">{parentCenter}</span>
                          <span className="text-[9px] text-stone-600 truncate">{parentTemple !== 'None' ? parentTemple : 'No Temple'}</span>
                        </div>
                        <div className="p-2 rounded-xl bg-blue-50/70 border border-blue-200/80 flex flex-col gap-0.5">
                          <span className="text-[8px] font-black uppercase tracking-wider text-blue-700 flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span> Collector Current
                          </span>
                          <span className="font-bold text-[10px] text-blue-950 truncate">{currentCenter}</span>
                          <span className="text-[9px] text-sky-700 truncate">{currentTemple !== 'None' ? currentTemple : 'No Temple'}</span>
                        </div>
                      </div>

                      {donation.on_behalf_of_name && (
                        <div className="mb-4 px-3 py-2 rounded-xl bg-purple-50 border border-purple-200 flex items-center justify-between">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <HeartHandshake className="w-4 h-4 text-purple-600 shrink-0" />
                            <span className="text-xs font-bold text-purple-900 truncate">
                              On Behalf: {donation.on_behalf_of_name}
                            </span>
                          </div>
                          <span className="text-[9px] font-extrabold uppercase tracking-wider text-purple-700 bg-purple-100/70 px-2 py-0.5 rounded shrink-0">
                            Behalf
                          </span>
                        </div>
                      )}

                      <div className="flex items-center gap-3 p-3 bg-gray-50 rounded-xl border border-gray-100 mb-4">
                        <div className="w-10 h-10 rounded-xl bg-orange-50 flex items-center justify-center text-sm font-bold text-orange-700 border border-orange-200/80 shadow-sm shrink-0">
                          {donation.donor_name ? donation.donor_name.charAt(0).toUpperCase() : 'D'}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-gray-900 font-bold truncate text-xs">{donation.donor_name}</p>
                          <p className="text-[10px] text-gray-500 flex items-center gap-1 truncate font-medium">
                            <Mail className="w-2.5 h-2.5 text-gray-400 shrink-0" />
                            {donation.donor_email}
                          </p>
                          {donorPhone && (
                            <p className="text-[10px] text-gray-600 flex items-center gap-1 truncate font-semibold mt-0.5">
                              <Phone className="w-2.5 h-2.5 text-emerald-600 shrink-0" />
                              {donorPhone}
                            </p>
                          )}
                          <p className="text-[9px] font-mono text-gray-500 truncate mt-0.5">{donation.txnid}</p>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-3 border-t border-gray-100">
                      <div className="flex flex-col">
                        <span className="text-base font-black text-gray-900">₹{Number(donation.amount || 0).toLocaleString('en-IN')}</span>
                        <span className="text-[8px] font-bold text-gray-400 uppercase tracking-wider">{donation.payment_method || 'Razorpay'}</span>
                      </div>
                      <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border ${donation.payment_status === 'captured' || donation.payment_status === 'success'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-amber-50 text-amber-700 border-amber-200'
                        }`}>
                        <CheckCircle2 className="w-3 h-3" />
                        <span className="text-[9px] font-bold uppercase tracking-wider">{donation.payment_status}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {filteredDonations.length === 0 && (
            <div className="p-16 text-center space-y-4 bg-white rounded-2xl border border-gray-200/80 shadow-sm">
              <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mx-auto border border-gray-200 shadow-sm">
                <Search className="w-6 h-6 text-gray-400" />
              </div>
              <div className="space-y-1">
                <h3 className="text-gray-900 font-bold text-base tracking-tight">No records discovered</h3>
                <p className="text-gray-500 text-xs max-w-sm mx-auto leading-relaxed">Adjust your filters or search query to find donations.</p>
              </div>
            </div>
          )}

          {/* Pagination Controls */}
          {(() => {
            const totalPages = Math.ceil(filteredDonations.length / pageSize);
            if (filteredDonations.length === 0) return null;
            return (
              <div className="flex flex-col md:flex-row items-center justify-between gap-4 px-5 py-4 bg-white rounded-2xl border border-gray-200/80 shadow-sm">
                <div className="flex items-center gap-3 order-2 md:order-1">
                  <span className="text-gray-500 font-bold text-[10px] uppercase tracking-wider">Page Size:</span>
                  <div className="flex items-center gap-1.5 bg-gray-50 p-1 rounded-xl border border-gray-200">
                    {[10, 20, 50].map(size => (
                      <button
                        key={size}
                        onClick={() => { setPageSize(size); setCurrentPage(1); }}
                        className={`w-8 h-8 rounded-lg text-xs font-bold transition-all ${pageSize === size ? 'bg-orange-600 text-white shadow-md shadow-orange-600/20' : 'bg-white text-gray-600 hover:text-gray-900 border border-gray-200'}`}
                      >{size}</button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-3 order-1 md:order-2">
                  <span className="text-gray-500 font-bold text-[10px] uppercase tracking-wider mr-2">
                    {((currentPage - 1) * pageSize) + 1} – {Math.min(currentPage * pageSize, filteredDonations.length)} <span className="text-gray-400 mx-1">/</span> {filteredDonations.length}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      disabled={currentPage === 1}
                      onClick={() => setCurrentPage(p => p - 1)}
                      className="w-8 h-8 rounded-lg bg-white text-gray-600 hover:text-gray-900 disabled:opacity-30 transition-all font-bold text-sm flex items-center justify-center border border-gray-200 shadow-sm"
                    >‹</button>
                    <div className="flex gap-1">
                      {Array.from({ length: Math.min(totalPages, 5) }, (_, i) => {
                        const page = totalPages <= 5 ? i + 1 : Math.max(1, Math.min(currentPage - 2, totalPages - 4)) + i;
                        if (page > totalPages || page < 1) return null;
                        return (
                          <button
                            key={page}
                            onClick={() => setCurrentPage(page)}
                            className={`w-8 h-8 rounded-lg text-xs font-bold transition-all border ${currentPage === page ? 'bg-orange-600 text-white border-orange-600 shadow-md shadow-orange-600/20' : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'}`}
                          >{page}</button>
                        );
                      })}
                    </div>
                    <button
                      disabled={currentPage === totalPages}
                      onClick={() => setCurrentPage(p => p + 1)}
                      className="w-8 h-8 rounded-lg bg-white text-gray-600 hover:text-gray-900 disabled:opacity-30 transition-all font-bold text-sm flex items-center justify-center border border-gray-200 shadow-sm"
                    >›</button>
                  </div>
                </div>
              </div>
            );
          })()}
        </>
      )}

      {activeTab === 'behalf-list' && (
        <div className="space-y-6 animate-in fade-in duration-500">
          {/* Behalf Devotees Management Header */}
          <div className="bg-white rounded-2xl border border-gray-200/80 shadow-xl shadow-gray-200/40 p-5 sm:p-6">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-6">
              <div className="space-y-1">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-purple-50 rounded-xl border border-purple-200/80">
                    <HeartHandshake className="w-5 h-5 text-purple-600" />
                  </div>
                  <h2 className="text-lg sm:text-xl font-bold text-gray-900 tracking-tight flex items-center gap-2">
                    Donation Collection Behalf Name List
                    <span className="px-2.5 py-0.5 bg-purple-50 rounded-full text-[10px] text-purple-700 font-bold border border-purple-200">
                      {behalfDevotees.length} Authorized
                    </span>
                  </h2>
                </div>
                <p className="text-gray-500 text-xs max-w-2xl">
                  Devotees listed here appear in the personal donation link generator as authorized recipients. Users who appear in this list also gain a dedicated ledger on their donation dashboard to track contributions collected on their behalf.
                </p>
              </div>

              {!isViewOnly && (
                <button
                  onClick={() => {
                    setFeedbackNotice(null);
                    setDevoteeSearchQuery('');
                    setDevoteeSearchResults([]);
                    setIsAddDevoteeModalOpen(true);
                  }}
                  className="px-5 py-2.5 bg-purple-600 text-white rounded-xl font-bold uppercase text-xs tracking-wider hover:bg-purple-700 transition-all flex items-center gap-2 group shadow-md shadow-purple-600/20 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4 group-hover:rotate-90 transition-transform" />
                  Issue New Devotee
                </button>
              )}
            </div>

            {/* Sub-Tab Switcher: Authorized Devotees vs Change Requests */}
            <div className="flex items-center gap-2 mb-6 border-b border-gray-100 pb-4">
              <button
                onClick={() => setBehalfSubTab('devotees')}
                className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-2 ${behalfSubTab === 'devotees'
                    ? 'bg-purple-600 text-white shadow-sm'
                    : 'text-gray-600 hover:text-gray-900 hover:bg-gray-100'
                  }`}
              >
                <HeartHandshake className="w-4 h-4" />
                Authorized Devotees ({behalfDevotees.length})
              </button>

              {!isViewOnly && (
                <button
                  onClick={() => setBehalfSubTab('requests')}
                  className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-2 relative ${behalfSubTab === 'requests'
                      ? 'bg-purple-600 text-white shadow-sm'
                      : 'text-gray-600 hover:text-gray-900 hover:bg-gray-100'
                    }`}
                >
                  <Clock className="w-4 h-4" />
                  Change Requests
                  {behalfChangeRequests.length > 0 && (
                    <span className={`px-2 py-0.5 rounded-full text-[9px] font-black ${behalfSubTab === 'requests'
                        ? 'bg-white text-purple-700'
                        : 'bg-amber-100 text-amber-800'
                      }`}>
                      {behalfChangeRequests.length} Pending
                    </span>
                  )}
                </button>
              )}
            </div>

            {behalfSubTab === 'devotees' && (
              <>
                {/* Quick Metrics */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
                  <div className="p-4 rounded-xl bg-purple-50/60 border border-purple-100 flex flex-col justify-between">
                    <span className="text-[10px] font-black uppercase tracking-wider text-purple-800">Total Devotees</span>
                    <span className="text-2xl font-black text-gray-900 mt-1">{behalfDevotees.length}</span>
                  </div>
                  <div className="p-4 rounded-xl bg-emerald-50/60 border border-emerald-100 flex flex-col justify-between">
                    <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800">Active Recipients</span>
                    <span className="text-2xl font-black text-emerald-700 mt-1">
                      {behalfDevotees.filter(d => d.is_active).length}
                    </span>
                  </div>
                  <div className="p-4 rounded-xl bg-orange-50/60 border border-orange-100 flex flex-col justify-between">
                    <span className="text-[10px] font-black uppercase tracking-wider text-orange-800">Raised On Behalf</span>
                    <span className="text-xl sm:text-2xl font-black text-gray-900 mt-1">
                      ₹{behalfTotalRaised.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div className="p-4 rounded-xl bg-blue-50/60 border border-blue-100 flex flex-col justify-between">
                    <span className="text-[10px] font-black uppercase tracking-wider text-blue-800">Contributions</span>
                    <span className="text-2xl font-black text-blue-700 mt-1">{behalfTotalContributions}</span>
                  </div>
                </div>

                {/* Search Bar */}
                <div className="relative mb-5">
                  <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <input
                    type="text"
                    value={behalfSearchTerm}
                    onChange={(e) => setBehalfSearchTerm(e.target.value)}
                    placeholder="Search authorized devotees by name, email, phone, center or temple..."
                    className="w-full bg-gray-50/70 border border-gray-200 rounded-xl pl-10 pr-4 py-2.5 text-xs font-semibold text-gray-800 outline-none focus:border-purple-500 focus:bg-white focus:ring-2 focus:ring-purple-100 transition-all placeholder:text-gray-400"
                  />
                </div>

                {/* Devotees List / Table */}
                {loadingBehalfDevotees ? (
                  <div className="py-20 flex flex-col items-center justify-center gap-3">
                    <Loader2 className="w-8 h-8 text-purple-600 animate-spin" />
                    <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">Loading Devotees...</p>
                  </div>
                ) : filteredBehalfDevotees.length === 0 ? (
                  <div className="py-16 text-center space-y-3 bg-gray-50/50 rounded-2xl border border-dashed border-gray-200">
                    <div className="w-14 h-14 bg-purple-50 rounded-2xl flex items-center justify-center mx-auto border border-purple-100 shadow-inner">
                      <HeartHandshake className="w-7 h-7 text-purple-500" />
                    </div>
                    <h3 className="text-gray-900 font-bold text-sm tracking-tight">
                      {behalfSearchTerm ? 'No matching devotees found' : 'No Behalf Devotees Issued Yet'}
                    </h3>
                    <p className="text-gray-500 text-xs max-w-sm mx-auto">
                      {behalfSearchTerm
                        ? 'Try adjusting your search criteria.'
                        : 'Click "Issue New Devotee" above to add registered users or create custom devotee entries.'}
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-gray-100 bg-gray-50/80">
                          <th className="px-5 py-3 text-[10px] font-extrabold text-gray-500 uppercase tracking-wider whitespace-nowrap">Authorized Devotee</th>
                          <th className="px-5 py-3 text-[10px] font-extrabold text-gray-500 uppercase tracking-wider whitespace-nowrap">Center & Temple</th>
                          <th className="px-5 py-3 text-[10px] font-extrabold text-gray-500 uppercase tracking-wider text-right whitespace-nowrap">Funds Raised on Behalf</th>
                          <th className="px-5 py-3 text-[10px] font-extrabold text-gray-500 uppercase tracking-wider text-center whitespace-nowrap">Status</th>
                          {!isViewOnly && (
                            <th className="px-5 py-3 text-[10px] font-extrabold text-gray-500 uppercase tracking-wider text-right whitespace-nowrap">Actions</th>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {filteredBehalfDevotees.map((devotee) => (
                          <tr key={devotee.id} className="hover:bg-purple-50/20 transition-colors group">
                            {/* 1. Devotee Identity */}
                            <td className="px-5 py-3.5">
                              <div className="flex items-center gap-3 min-w-[200px]">
                                <div className="w-9 h-9 rounded-xl bg-purple-50 flex items-center justify-center text-xs font-bold text-purple-700 border border-purple-200/80 shrink-0 shadow-sm">
                                  {devotee.name ? devotee.name.charAt(0).toUpperCase() : 'D'}
                                </div>
                                <div className="flex flex-col min-w-0">
                                  <span className="text-gray-900 font-bold text-xs truncate flex items-center gap-1.5">
                                    {devotee.name}
                                    {devotee.user_id && (
                                      <span className="text-[8px] bg-purple-100 text-purple-700 px-1.5 py-0.2 rounded font-extrabold uppercase">
                                        Member
                                      </span>
                                    )}
                                  </span>
                                  {devotee.email && (
                                    <span className="text-[10px] text-gray-500 truncate flex items-center gap-1 font-medium">
                                      <Mail className="w-2.5 h-2.5 text-gray-400 shrink-0" />
                                      {devotee.email}
                                    </span>
                                  )}
                                  {devotee.phone && (
                                    <span className="text-[10px] text-gray-600 truncate flex items-center gap-1 font-semibold mt-0.5">
                                      <Phone className="w-2.5 h-2.5 text-emerald-600 shrink-0" />
                                      {devotee.phone}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </td>

                            {/* 2. Center & Temple */}
                            <td className="px-5 py-3.5">
                              <div className="flex flex-col gap-1 min-w-[130px]">
                                <span className="font-bold text-[10px] text-stone-800 bg-stone-100 border border-stone-200/90 px-2 py-0.5 rounded-md w-fit whitespace-nowrap">
                                  {devotee.center || 'No Center'}
                                </span>
                                {devotee.temple && (
                                  <span className="text-[9px] text-orange-700 font-semibold px-1.5 py-0.2 bg-orange-50 border border-orange-200/80 rounded w-fit whitespace-nowrap">
                                    {devotee.temple}
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* 3. Funds Raised */}
                            <td className="px-5 py-3.5 text-right">
                              <div className="flex flex-col items-end gap-0.5">
                                <div className="flex items-center gap-0.5 text-gray-900 font-black text-sm sm:text-base">
                                  <IndianRupee className="w-3 h-3 text-purple-600" />
                                  {Number(devotee.total_raised || 0).toLocaleString('en-IN')}
                                </div>
                                <span className="text-[9px] font-bold text-gray-500">
                                  {devotee.donation_count || 0} donations
                                </span>
                              </div>
                            </td>

                            {/* 4. Active Status Toggle */}
                            <td className="px-5 py-3.5 text-center">
                              {isViewOnly ? (
                                <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-bold uppercase ${devotee.is_active
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : 'bg-gray-100 text-gray-500 border border-gray-200'
                                  }`}>
                                  <span className={`w-1.5 h-1.5 rounded-full ${devotee.is_active ? 'bg-emerald-600' : 'bg-gray-400'}`}></span>
                                  {devotee.is_active ? 'Active' : 'Disabled'}
                                </span>
                              ) : (
                                <button
                                  onClick={() => handleToggleDevoteeStatus(devotee.id, devotee.is_active)}
                                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-bold uppercase transition-all shadow-sm ${devotee.is_active
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                                      : 'bg-gray-100 text-gray-500 border border-gray-200 hover:bg-gray-200'
                                    }`}
                                  title={devotee.is_active ? 'Click to deactivate' : 'Click to activate'}
                                >
                                  <span className={`w-1.5 h-1.5 rounded-full ${devotee.is_active ? 'bg-emerald-600 animate-pulse' : 'bg-gray-400'}`}></span>
                                  {devotee.is_active ? 'Active' : 'Disabled'}
                                </button>
                              )}
                            </td>

                            {/* 5. Actions */}
                            {!isViewOnly && (
                              <td className="px-5 py-3.5 text-right">
                                <button
                                  onClick={() => handleDeleteDevotee(devotee.id, devotee.name)}
                                  className="p-1.5 rounded-lg text-gray-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                                  title="Remove from Behalf List"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}

            {behalfSubTab === 'requests' && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 mb-2">
                  <div>
                    <h3 className="text-base font-bold text-gray-900 tracking-tight">Behalf Link Change Requests</h3>
                    <p className="text-gray-500 text-xs">Review requests from users who wish to change their locked donation collection devotee.</p>
                  </div>
                  <button
                    onClick={() => loadBehalfChangeRequests()}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold rounded-xl transition-all shadow-sm"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Refresh Requests
                  </button>
                </div>

                {loadingChangeRequests ? (
                  <div className="py-16 flex flex-col items-center justify-center gap-3">
                    <Loader2 className="w-8 h-8 text-purple-600 animate-spin" />
                    <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">Loading Requests...</p>
                  </div>
                ) : behalfChangeRequests.length === 0 ? (
                  <div className="py-16 text-center space-y-3 bg-gray-50/50 rounded-2xl border border-dashed border-gray-200">
                    <div className="w-14 h-14 bg-purple-50 rounded-2xl flex items-center justify-center mx-auto border border-purple-100 shadow-inner">
                      <Check className="w-7 h-7 text-purple-600" />
                    </div>
                    <h3 className="text-gray-900 font-bold text-sm tracking-tight">No Pending Change Requests</h3>
                    <p className="text-gray-500 text-xs max-w-sm mx-auto">
                      All user behalf link assignments are currently up-to-date and approved.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-gray-100 bg-gray-50/80">
                          <th className="px-5 py-3 text-[10px] font-extrabold text-gray-500 uppercase tracking-wider whitespace-nowrap">Collector User</th>
                          <th className="px-5 py-3 text-[10px] font-extrabold text-gray-500 uppercase tracking-wider whitespace-nowrap">Current Locked Behalf</th>
                          <th className="px-5 py-3 text-[10px] font-extrabold text-purple-700 uppercase tracking-wider whitespace-nowrap">Requested New Behalf</th>
                          <th className="px-5 py-3 text-[10px] font-extrabold text-gray-500 uppercase tracking-wider whitespace-nowrap">Reason & Date</th>
                          <th className="px-5 py-3 text-[10px] font-extrabold text-gray-500 uppercase tracking-wider text-right whitespace-nowrap">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {behalfChangeRequests.map((req) => (
                          <tr key={req.id} className="hover:bg-purple-50/20 transition-colors group">
                            {/* User details */}
                            <td className="px-5 py-3.5">
                              <div className="flex flex-col min-w-[160px]">
                                <span className="font-bold text-xs text-gray-900 truncate">{req.name}</span>
                                {req.email && (
                                  <span className="text-[10px] text-gray-500 truncate flex items-center gap-1 font-medium">
                                    <Mail className="w-2.5 h-2.5 text-gray-400 shrink-0" />
                                    {req.email}
                                  </span>
                                )}
                                {req.phone && (
                                  <span className="text-[10px] text-gray-600 truncate flex items-center gap-1 font-semibold mt-0.5">
                                    <Phone className="w-2.5 h-2.5 text-emerald-600 shrink-0" />
                                    {req.phone}
                                  </span>
                                )}
                                {(req.current_center || req.center) && (
                                  <span className="text-[8px] bg-gray-100 border border-gray-200 text-gray-600 px-1.5 py-0.2 rounded font-semibold w-fit mt-0.5">
                                    {req.current_center || req.center}
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* Current Locked Behalf */}
                            <td className="px-5 py-3.5">
                              <span className="font-bold text-xs text-stone-700 bg-stone-100 border border-stone-200 px-2 py-0.5 rounded-md inline-block">
                                {req.selected_behalf_name || 'None'}
                              </span>
                            </td>

                            {/* Requested New Behalf */}
                            <td className="px-5 py-3.5">
                              <div className="flex flex-col gap-0.5">
                                <span className="font-black text-xs text-purple-900 bg-purple-100 border border-purple-200 px-2 py-0.5 rounded-md inline-block shadow-sm">
                                  {req.behalf_change_request_name}
                                </span>
                                <span className="text-[8px] font-bold text-purple-600 tracking-wider uppercase">Pending Approval</span>
                              </div>
                            </td>

                            {/* Reason & Date */}
                            <td className="px-5 py-3.5">
                              <div className="flex flex-col gap-0.5 max-w-[220px]">
                                <p className="text-xs text-gray-700 font-medium line-clamp-2">
                                  {req.behalf_change_request_reason ? `"${req.behalf_change_request_reason}"` : <span className="text-gray-400 italic">No reason provided</span>}
                                </p>
                                {req.behalf_change_requested_at && (
                                  <span className="text-[9px] text-gray-400 flex items-center gap-1">
                                    <Clock className="w-2.5 h-2.5" />
                                    {new Date(req.behalf_change_requested_at).toLocaleDateString('en-IN', {
                                      day: 'numeric',
                                      month: 'short',
                                      year: 'numeric'
                                    })}
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* Actions */}
                            <td className="px-5 py-3.5 text-right whitespace-nowrap">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  disabled={isProcessingRequest === req.id}
                                  onClick={() => handleApproveChangeRequest(req.id)}
                                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-bold uppercase tracking-wider transition-all shadow-sm flex items-center gap-1"
                                >
                                  {isProcessingRequest === req.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                                  Approve
                                </button>
                                <button
                                  disabled={isProcessingRequest === req.id}
                                  onClick={() => handleRejectChangeRequest(req.id)}
                                  className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-all"
                                >
                                  Reject
                                </button>
                                <button
                                  disabled={isProcessingRequest === req.id}
                                  onClick={() => handleAdminResetUserBehalf(req.id, req.name)}
                                  className="px-2 py-1.5 text-gray-400 hover:text-gray-700 rounded-lg text-[10px] font-bold tracking-wider hover:bg-gray-100 transition-all"
                                  title="Reset / Clear Selection"
                                >
                                  Reset
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'missing-links' && (
        <div className="space-y-6 animate-in fade-in duration-500">
          <div className="bg-white rounded-2xl border border-gray-200/80 shadow-xl shadow-gray-200/40 overflow-hidden p-5 sm:p-6">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-6">
              <div className="space-y-1">
                <h2 className="text-lg sm:text-xl font-bold text-gray-900 tracking-tight flex items-center gap-2.5">
                  Collectors without Links
                  <span className="px-2.5 py-0.5 bg-orange-50 rounded-full text-[10px] text-orange-700 font-bold border border-orange-200">
                    {usersWithoutSlugs.length} Pending
                  </span>
                </h2>
                <p className="text-gray-500 text-xs">Members who need a Membership ID generated to activate their donation page.</p>
              </div>

              <button
                onClick={() => router.push('/dashboard/admin/membership')}
                className="px-5 py-2.5 bg-orange-600 text-white rounded-xl font-bold uppercase text-xs tracking-wider hover:bg-orange-700 transition-all flex items-center gap-2 group shadow-md shadow-orange-600/20"
              >
                <Plus className="w-4 h-4 group-hover:rotate-90 transition-transform" />
                Go to Membership Management
              </button>
            </div>

            {loadingUsers ? (
              <div className="py-20 flex flex-col items-center justify-center gap-3">
                <Loader2 className="w-8 h-8 text-orange-500 animate-spin" />
                <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">Scanning Database...</p>
              </div>
            ) : usersWithoutSlugs.length === 0 ? (
              <div className="py-24 text-center space-y-3">
                <div className="w-16 h-16 bg-emerald-50 rounded-2xl flex items-center justify-center mx-auto border border-emerald-100 shadow-inner">
                  <CheckCircle2 className="w-7 h-7 text-emerald-600" />
                </div>
                <h3 className="text-gray-900 font-bold text-base tracking-tight">All Links Active</h3>
                <p className="text-gray-500 text-xs max-w-sm mx-auto">Every platform member currently has a personalized donation link assigned and ready for use.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {usersWithoutSlugs.map((user) => (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    key={user.id}
                    className="bg-gray-50/60 rounded-2xl p-4 border border-gray-200 hover:border-orange-300 hover:bg-white transition-all group shadow-sm"
                  >
                    <div className="flex items-start justify-between mb-4">
                      <div className="w-10 h-10 rounded-xl bg-orange-50 flex items-center justify-center text-sm font-bold text-orange-700 border border-orange-200/80 group-hover:border-orange-300 transition-colors">
                        {user.name?.charAt(0) || 'U'}
                      </div>
                      <div className="px-2.5 py-0.5 bg-white rounded-md text-[8px] font-bold text-gray-600 uppercase tracking-wider border border-gray-200">
                        {user.center || 'No Center'}
                      </div>
                    </div>

                    <div className="space-y-0.5 mb-4">
                      <h4 className="text-gray-900 font-bold text-sm tracking-tight line-clamp-1">{user.name}</h4>
                      <p className="text-[10px] text-gray-500 line-clamp-1 flex items-center gap-1">
                        <Mail className="w-3 h-3 text-gray-400" />
                        {user.email}
                      </p>
                    </div>

                    <div className="pt-3 border-t border-gray-200">
                      <button
                        onClick={() => router.push('/dashboard/admin/membership')}
                        className="w-full py-2 bg-gray-900 text-white rounded-lg font-bold uppercase text-[9px] tracking-wider hover:bg-orange-600 transition-all flex items-center justify-center gap-1.5 shadow-sm"
                      >
                        Generate Link
                        <ArrowUpRight className="w-3 h-3" />
                      </button>
                    </div>
                  </motion.div>
                ))}
              </div>
            )}

            <div className="mt-8 p-4 bg-amber-50 rounded-2xl border border-amber-200 flex items-start gap-3">
              <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <p className="text-xs text-amber-800 leading-relaxed font-medium">
                <span className="font-bold">Note:</span> A user&apos;s donation link is automatically activated when their unique Membership ID is generated. This ensures all contributions are correctly attributed to their official identity.
              </p>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'theme' && !isViewOnly && (
        <div className="space-y-6">
          <div className="bg-white rounded-3xl border border-gray-200/80 shadow-sm p-6 sm:p-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-gray-100">
              <div>
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-orange-50 border border-orange-200 text-orange-800 text-[10px] font-black uppercase tracking-wider mb-2">
                  <Palette className="w-3.5 h-3.5" />
                  <span>Public Donation Page Appearance</span>
                </div>
                <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                  Donation Campaign Theme
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 mt-1 max-w-2xl">
                  Switch the full-page theme across all public <code className="text-orange-700 font-bold">/donate/[slug]</code> links without creating separate pages. Changes take effect immediately.
                </p>
              </div>
              <a
                href="/donate/2026GUW00001"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-all shrink-0"
              >
                <span>Open Live Page</span>
                <ArrowUpRight className="w-4 h-4" />
              </a>
            </div>

            {themeNotice && (
              <div
                className={`mt-5 p-3.5 rounded-xl text-xs font-bold border flex items-center gap-2 ${
                  themeNotice.type === 'error'
                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                }`}
              >
                {themeNotice.type === 'error' ? (
                  <XCircle className="w-4 h-4 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                )}
                <span>{themeNotice.message}</span>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mt-6">
              {DONATION_THEME_LIST.map((t) => {
                const isActive = activeDonationTheme === t.id;
                const isBusy = isUpdatingTheme === t.id;
                return (
                  <div
                    key={t.id}
                    className={`rounded-2xl border-2 p-5 sm:p-6 transition-all flex flex-col justify-between ${
                      isActive
                        ? 'border-orange-500 bg-orange-50/30 shadow-md ring-2 ring-orange-200/70'
                        : 'border-gray-200 bg-white hover:border-gray-300'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="w-11 h-11 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center text-2xl shrink-0">
                            {t.emoji}
                          </div>
                          <div>
                            <h3 className="text-base font-black text-slate-900 leading-tight">{t.name}</h3>
                            <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mt-0.5">
                              {t.shortName}
                            </p>
                          </div>
                        </div>

                        {isActive && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-black uppercase tracking-wider shrink-0">
                            <Check className="w-3 h-3" /> Active
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-slate-600 leading-relaxed mt-3">{t.description}</p>

                      {/* Color Swatches */}
                      <div className="flex items-center gap-2 mt-4">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mr-1">
                          Palette:
                        </span>
                        {t.swatches.map((hex, i) => (
                          <span
                            key={i}
                            className="w-6 h-6 rounded-full border border-slate-300 shadow-2xs"
                            style={{ backgroundColor: hex }}
                            title={hex}
                          />
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 mt-5 pt-4 border-t border-gray-100">
                      <a
                        href={`/donate/2026GUW00001?theme=${t.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-gray-300 bg-white hover:bg-gray-50 text-slate-700 font-bold text-xs transition-all"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Preview</span>
                      </a>

                      <button
                        type="button"
                        disabled={isActive || Boolean(isUpdatingTheme)}
                        onClick={async () => {
                          setIsUpdatingTheme(t.id);
                          setThemeNotice(null);
                          try {
                            const res = await updateDonationTheme(t.id);
                            if (res.success && res.theme) {
                              setActiveDonationTheme(res.theme);
                              setThemeNotice({
                                type: 'success',
                                message: `Switched live donation pages to "${t.name}".`,
                              });
                            } else {
                              setThemeNotice({
                                type: 'error',
                                message: res.error || 'Failed to update theme.',
                              });
                            }
                          } catch (err: any) {
                            setThemeNotice({
                              type: 'error',
                              message: err.message || 'Error updating theme.',
                            });
                          } finally {
                            setIsUpdatingTheme(null);
                          }
                        }}
                        className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl font-black text-xs uppercase tracking-wider transition-all ${
                          isActive
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-200 cursor-default'
                            : 'bg-orange-600 hover:bg-orange-700 text-white shadow-sm cursor-pointer'
                        }`}
                      >
                        {isBusy ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Saving...</span>
                          </>
                        ) : isActive ? (
                          <span>Currently Live</span>
                        ) : (
                          <span>Activate Theme</span>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      <ConfirmationModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onConfirm={handleConfirmGatewayChange}
        gateway={selectedGateway}
        isLoading={isToggling}
      />

      {/* Modal: Issue Devotee For Behalf Collection */}
      {isAddDevoteeModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md">
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            className="bg-white rounded-[2rem] shadow-2xl border border-white max-w-lg w-full overflow-hidden flex flex-col max-h-[90vh]"
          >
            {/* Modal Header */}
            <div className="bg-purple-600 p-6 text-white relative flex justify-between items-start">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <HeartHandshake className="w-5 h-5 text-purple-200" />
                  <h2 className="text-xl font-black tracking-tight">Issue Behalf Devotee</h2>
                </div>
                <p className="text-purple-100 text-xs font-medium">
                  Authorize a devotee so users can collect donations on their behalf.
                </p>
              </div>
              <button
                onClick={() => setIsAddDevoteeModalOpen(false)}
                className="p-1 rounded-lg text-purple-200 hover:text-white hover:bg-white/10 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto space-y-5 flex-1">
              {/* Feedback Notice */}
              {feedbackNotice && (
                <div className={`p-3 rounded-xl text-xs font-bold border flex items-center gap-2 ${feedbackNotice.type === 'error'
                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  }`}>
                  {feedbackNotice.type === 'error' ? <XCircle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
                  <span>{feedbackNotice.message}</span>
                </div>
              )}

              {/* Toggle Mode: Search User vs Manual Form */}
              <div className="flex rounded-xl bg-gray-100 p-1 border border-gray-200">
                <button
                  type="button"
                  onClick={() => setManualDevoteeMode(false)}
                  className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all ${!manualDevoteeMode ? 'bg-white text-purple-900 shadow-sm' : 'text-gray-600 hover:text-gray-900'
                    }`}
                >
                  Select from Users
                </button>
                <button
                  type="button"
                  onClick={() => setManualDevoteeMode(true)}
                  className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all ${manualDevoteeMode ? 'bg-white text-purple-900 shadow-sm' : 'text-gray-600 hover:text-gray-900'
                    }`}
                >
                  Enter Manually
                </button>
              </div>

              {!manualDevoteeMode ? (
                /* Search Users Section */
                <div className="space-y-3">
                  <div className="relative">
                    <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                    <input
                      type="text"
                      value={devoteeSearchQuery}
                      onChange={(e) => handleSearchDevoteeUsers(e.target.value)}
                      placeholder="Type name, email, or phone of registered devotee..."
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl pl-10 pr-4 py-2.5 text-xs font-semibold text-gray-800 outline-none focus:border-purple-500 focus:bg-white focus:ring-2 focus:ring-purple-100 transition-all placeholder:text-gray-400"
                    />
                    {isSearchingUsers && (
                      <Loader2 className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-purple-600 animate-spin" />
                    )}
                  </div>

                  <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
                    {devoteeSearchResults.map((u) => {
                      const alreadyAdded = behalfDevotees.some(bd => bd.user_id === u.id);
                      return (
                        <div
                          key={u.id}
                          className="p-3 bg-gray-50 rounded-xl border border-gray-200/80 flex items-center justify-between gap-3 hover:bg-purple-50/40 hover:border-purple-200 transition-all"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-gray-900 truncate">{u.name}</p>
                            <p className="text-[10px] text-gray-500 truncate">{u.email}</p>
                            <div className="flex gap-1.5 mt-1">
                              {u.center && (
                                <span className="text-[8px] bg-white border border-gray-200 text-gray-600 px-1.5 py-0.2 rounded font-semibold truncate">
                                  {u.center}
                                </span>
                              )}
                              {u.phone && (
                                <span className="text-[8px] text-emerald-700 font-semibold truncate">
                                  {u.phone}
                                </span>
                              )}
                            </div>
                          </div>

                          <button
                            disabled={alreadyAdded || isAddingDevotee}
                            onClick={() => handleSelectAndAddDevotee(u)}
                            className={`px-3 py-1.5 rounded-lg text-[10px] font-bold uppercase transition-all flex items-center gap-1 shrink-0 ${alreadyAdded
                                ? 'bg-gray-200 text-gray-500 cursor-not-allowed'
                                : 'bg-purple-600 hover:bg-purple-700 text-white shadow-sm'
                              }`}
                          >
                            {alreadyAdded ? 'Issued' : '+ Issue'}
                          </button>
                        </div>
                      );
                    })}

                    {devoteeSearchQuery.trim().length >= 2 && !isSearchingUsers && devoteeSearchResults.length === 0 && (
                      <div className="p-4 text-center text-xs text-gray-500">
                        No registered members matched &ldquo;{devoteeSearchQuery}&rdquo;. You can switch to &ldquo;Enter Manually&rdquo; above.
                      </div>
                    )}
                    {devoteeSearchQuery.trim().length < 2 && (
                      <div className="p-4 text-center text-xs text-gray-400">
                        Type at least 2 characters to search registered users.
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                /* Manual Entry Form */
                <form onSubmit={handleManualAddDevotee} className="space-y-3.5">
                  <div>
                    <label className="block text-[10px] font-bold text-gray-600 uppercase tracking-wider mb-1">
                      Devotee Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={manualDevoteeForm.name}
                      onChange={(e) => setManualDevoteeForm({ ...manualDevoteeForm, name: e.target.value })}
                      placeholder="e.g. Radheshyam Das"
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2 text-xs font-semibold text-gray-800 outline-none focus:border-purple-500 focus:bg-white focus:ring-2 focus:ring-purple-100 transition-all"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-bold text-gray-600 uppercase tracking-wider mb-1">
                        Email Address
                      </label>
                      <input
                        type="email"
                        value={manualDevoteeForm.email}
                        onChange={(e) => setManualDevoteeForm({ ...manualDevoteeForm, email: e.target.value })}
                        placeholder="devotee@example.com"
                        className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold text-gray-800 outline-none focus:border-purple-500 focus:bg-white focus:ring-2 focus:ring-purple-100 transition-all"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-gray-600 uppercase tracking-wider mb-1">
                        Phone Number
                      </label>
                      <input
                        type="tel"
                        value={manualDevoteeForm.phone}
                        onChange={(e) => setManualDevoteeForm({ ...manualDevoteeForm, phone: e.target.value })}
                        placeholder="+91 9876543210"
                        className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold text-gray-800 outline-none focus:border-purple-500 focus:bg-white focus:ring-2 focus:ring-purple-100 transition-all"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-bold text-gray-600 uppercase tracking-wider mb-1">
                        Center Name
                      </label>
                      <input
                        type="text"
                        value={manualDevoteeForm.center}
                        onChange={(e) => setManualDevoteeForm({ ...manualDevoteeForm, center: e.target.value })}
                        placeholder="e.g. Pune Camp"
                        className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold text-gray-800 outline-none focus:border-purple-500 focus:bg-white focus:ring-2 focus:ring-purple-100 transition-all"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-gray-600 uppercase tracking-wider mb-1">
                        Temple Name
                      </label>
                      <input
                        type="text"
                        value={manualDevoteeForm.temple}
                        onChange={(e) => setManualDevoteeForm({ ...manualDevoteeForm, temple: e.target.value })}
                        placeholder="e.g. ISKCON NVCC"
                        className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold text-gray-800 outline-none focus:border-purple-500 focus:bg-white focus:ring-2 focus:ring-purple-100 transition-all"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isAddingDevotee || !manualDevoteeForm.name.trim()}
                    className="w-full py-3 bg-purple-600 text-white rounded-xl font-bold uppercase text-xs tracking-wider hover:bg-purple-700 disabled:opacity-50 transition-all flex items-center justify-center gap-2 mt-4 shadow-md shadow-purple-600/20"
                  >
                    {isAddingDevotee ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                    Add Devotee to Behalf List
                  </button>
                </form>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}

