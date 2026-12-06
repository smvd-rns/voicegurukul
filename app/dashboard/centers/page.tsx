'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/components/providers/AuthProvider';
import { useRouter } from 'next/navigation';
import { Upload, FileSpreadsheet, AlertCircle, CheckCircle, Plus, Trash2, Edit2, X, Search, MapPin, Building2, Users } from 'lucide-react';
import { getCentersByLocationFromLocal, addCenterToLocal, deleteCenterFromLocal, CenterData } from '@/lib/data/local-centers';
import { supabase } from '@/lib/supabase/config';
import { fetchJsonWithRetry } from '@/lib/utils/fetch-retry';
import { toast } from 'react-hot-toast';
import { getRoleHierarchyNumber } from '@/lib/utils/roles';
import SearchableSelect from '@/components/ui/SearchableSelect';

export default function CentersPage() {
  const { userData } = useAuth();
  const router = useRouter();
  const [centers, setCenters] = useState<CenterData[]>([]);
  const [temples, setTemples] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [file, setFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState({ processed: 0, total: 0, errors: 0 });
  const [users, setUsers] = useState<any[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);

  // UI States
  const [searchTerm, setSearchTerm] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  // Sorting & Filtering States
  const [sortBy, setSortBy] = useState<'name-asc' | 'name-desc' | 'temple-asc' | 'temple-desc' | 'city-asc' | 'city-desc'>('name-asc');
  const [selectedCity, setSelectedCity] = useState<string>('All');
  const [selectedState, setSelectedState] = useState<string>('All');
  const [selectedTemple, setSelectedTemple] = useState<string>('All');

  // Add Center Form State
  const [newCenter, setNewCenter] = useState<{
    id?: string;
    name: string;
    templeId: string;
    address: string;
    contact: string;
    projectManagerId?: string;
    projectAdvisorId?: string;
    actingManagerId?: string;
    ocId?: string;
    careGiverId?: string;
    youthPreacherId?: string;
    internalManagerId?: string;
    preachingCoordinatorIds: string[];
    morningProgramInChargeId?: string;
    mentorIds: string[];
    frontlinerIds: string[];
    accountantId?: string;
    kitchenHeadId?: string;
    studyInChargeId?: string;
    eventAdminId?: string;
    easyInchargeIds: string[];
    prernaInchargeIds: string[];
  }>({
    name: '',
    templeId: '',
    address: '',
    contact: '',
    projectManagerId: '',
    projectAdvisorId: '',
    actingManagerId: '',
    ocId: '',
    careGiverId: '',
    youthPreacherId: '',
    internalManagerId: '',
    preachingCoordinatorIds: [],
    morningProgramInChargeId: '',
    mentorIds: [],
    frontlinerIds: [],
    accountantId: '',
    kitchenHeadId: '',
    studyInChargeId: '',
    eventAdminId: '',
    easyInchargeIds: [],
    prernaInchargeIds: []
  });
  const [multiRoleSearch, setMultiRoleSearch] = useState<Record<string, string>>({});

  const [isEditing, setIsEditing] = useState(false);

  // Delete confirmation modal state
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [centerToDelete, setCenterToDelete] = useState<CenterData | null>(null);

  // Only Super Admin (Role 8) can access this page
  const userRoles = userData?.role ? (Array.isArray(userData.role) ? userData.role : [userData.role]) : [];
  const isSuperAdmin = userRoles.includes('super_admin') || userRoles.includes(8 as any);

  useEffect(() => {
    if (!isSuperAdmin) {
      router.push('/dashboard');
      return;
    }
    loadCenters();
    loadTemples();
    loadUsers(); // Fetch users when loading
  }, [isSuperAdmin, router]);

  const loadUsers = async () => {
    setLoadingUsers(true);
    try {
      const data = await fetchJsonWithRetry('/api/centers/eligible-roles');
      setUsers(data || []);
    } catch (error) {
      console.error('Error loading users:', error);
      toast.error('Failed to load users');
    } finally {
      setLoadingUsers(false);
    }
  };

  const loadCenters = async () => {
    setLoading(true);
    try {
      const cacheKey = 'admin_centers_cache_v1';
      if (typeof window !== 'undefined') {
        const cached = sessionStorage.getItem(cacheKey);
        if (cached) {
          try {
            const parsed = JSON.parse(cached);
            if (Date.now() - parsed.timestamp < 120000 && Array.isArray(parsed.centers) && parsed.centers.length > 0) {
              setCenters(parsed.centers);
              setLoading(false);
              return;
            }
          } catch {}
        }
      }

      if (!supabase) return;

      const { data, error } = await supabase
        .from('centers')
        .select('*, temple_id, temple_name')
        .order('name');

      if (error) throw error;

      // Map to match CenterData interface but include new fields
      const formattedCenters = ((data || []) as any[]).map((center: any) => ({
        ...center,
        // Ensure backward compatibility if types mismatch
        templeId: center.temple_id,
        templeName: center.temple_name
      }));

      setCenters(formattedCenters);
      try {
        sessionStorage.setItem(cacheKey, JSON.stringify({ timestamp: Date.now(), centers: formattedCenters }));
      } catch {}
    } catch (error) {
      console.error('Error loading centers:', error);
      toast.error('Failed to load centers');
    } finally {
      setLoading(false);
    }
  };

  const loadTemples = async () => {
    if (!supabase) return;
    const { data, error } = await supabase
      .from('temples')
      .select('*')
      .order('name');

    if (data) {
      setTemples(data);
    }
  };

  // Prepare searchable options for temples
  const templeOptions = temples.map(temple => ({
    id: temple.id,
    name: `${temple.name}${temple.city ? ` (${temple.city})` : ''}`,
    email: temple.state ? `State: ${temple.state}` : undefined
  }));

  // Get unique states, cities, and temples for the filter dropdowns
  const uniqueStates = Array.from(new Set(centers.map(c => c.state).filter(Boolean))).sort();
  const uniqueCities = Array.from(new Set(centers.map(c => c.city).filter(Boolean))).sort();
  const uniqueTemples = Array.from(new Set(centers.map(c => c.temple_name).filter(Boolean))).sort();

  // Filter & Sort centers based on search, state, city, temple, and sort order
  const filteredCenters = centers
    .filter(center => {
      const matchesSearch =
        center.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        center.city.toLowerCase().includes(searchTerm.toLowerCase()) ||
        center.state.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (center.temple_name || '').toLowerCase().includes(searchTerm.toLowerCase());

      const matchesState = selectedState === 'All' || center.state === selectedState;
      const matchesCity = selectedCity === 'All' || center.city === selectedCity;
      const matchesTemple = selectedTemple === 'All' || center.temple_name === selectedTemple;

      return matchesSearch && matchesState && matchesCity && matchesTemple;
    })
    .sort((a, b) => {
      if (sortBy === 'name-asc') {
        return a.name.localeCompare(b.name);
      } else if (sortBy === 'name-desc') {
        return b.name.localeCompare(a.name);
      } else if (sortBy === 'temple-asc') {
        return (a.temple_name || '').localeCompare(b.temple_name || '');
      } else if (sortBy === 'temple-desc') {
        return (b.temple_name || '').localeCompare(a.temple_name || '');
      } else if (sortBy === 'city-asc') {
        return a.city.localeCompare(b.city);
      } else if (sortBy === 'city-desc') {
        return b.city.localeCompare(a.city);
      }
      return 0;
    });

  // Pagination Logic
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, selectedState, selectedCity, selectedTemple]);

  const totalPages = Math.ceil(filteredCenters.length / itemsPerPage);
  const paginatedCenters = filteredCenters.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  );

  // Stats
  const totalCenters = centers.length;
  const totalCities = new Set(centers.map(c => c.city)).size;
  const totalStates = new Set(centers.map(c => c.state)).size;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile) {
      if (selectedFile.type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
        selectedFile.type === 'application/vnd.ms-excel' ||
        selectedFile.name.endsWith('.xlsx') ||
        selectedFile.name.endsWith('.xls')) {
        setFile(selectedFile);
        setError('');
      } else {
        setError('Please select a valid Excel file (.xlsx or .xls)');
        setFile(null);
      }
    }
  };

  const parseExcel = async (file: File): Promise<any[]> => {
    return new Promise(async (resolve, reject) => {
      try {
        const XLSX = await import('xlsx');
        const reader = new FileReader();
        reader.onload = (e) => {
          try {
            const data = new Uint8Array(e.target?.result as ArrayBuffer);
            const workbook = XLSX.read(data, { type: 'array' });
            const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
            const jsonData = XLSX.utils.sheet_to_json(firstSheet);
            resolve(jsonData);
          } catch (error) {
            reject(new Error('Failed to parse Excel file. Please ensure it is a valid Excel file.'));
          }
        };
        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsArrayBuffer(file);
      } catch (error) {
        reject(new Error('Failed to load Excel parser. Please refresh the page and try again.'));
      }
    });
  };

  const handleImport = async () => {
    if (!file) {
      setError('Please select a file');
      return;
    }

    setImporting(true);
    setError('');
    setProgress({ processed: 0, total: 0, errors: 0 });

    try {
      const data = await parseExcel(file);
      setProgress({ processed: 0, total: data.length, errors: 0 });

      let processed = 0;
      let errors = 0;

      for (const row of data) {
        try {
          const name = row.name || row.Name || '';
          const state = row.state || row.State || '';
          const city = row.city || row.City || '';
          const address = row.address || row.Address || '';
          const contact = row.contact || row.Contact || '';

          if (!name || !state || !city) {
            errors++;
            continue;
          }

          await addCenterToLocal({
            name,
            state,
            city,
            address: address || undefined,
            contact: contact || undefined,
          });

          processed++;
          setProgress({ processed, total: data.length, errors });
        } catch (err: any) {
          console.error('Error importing center:', err);
          errors++;
          setProgress({ processed, total: data.length, errors });
        }
      }

      toast.success(`Successfully imported ${processed} centers. ${errors} errors.`);
      setFile(null);
      loadCenters();

      const fileInput = document.getElementById('excel-file') as HTMLInputElement;
      if (fileInput) fileInput.value = '';
    } catch (err: any) {
      setError(err.message || 'Failed to import file');
      toast.error('Failed to import file');
    } finally {
      setImporting(false);
    }
  };

  const handleAddCenter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCenter.name || !newCenter.templeId) {
      setError('Name and Temple are required');
      return;
    }

    if (!isSuperAdmin && !isEditing && !newCenter.projectManagerId) {
      setError('Project Manager is required');
      toast.error('Project Manager is required');
      return;
    }

    const selectedTemple = temples.find(t => t.id === newCenter.templeId);
    if (!selectedTemple) {
      setError('Invalid temple selected');
      return;
    }

    console.log('Adding center with temple:', selectedTemple);
    console.log('Payload:', {
      name: newCenter.name,
      state: selectedTemple.state,
      city: selectedTemple.city,
      address: newCenter.address || selectedTemple.address,
      contact: newCenter.contact || null,
      temple_id: newCenter.templeId,
      temple_name: selectedTemple.name,
      project_manager_id: newCenter.projectManagerId || undefined,
      project_advisor_id: newCenter.projectAdvisorId,
      acting_manager_id: newCenter.actingManagerId
    });

    const selectedPM = users.find(u => u.id === newCenter.projectManagerId);
    const selectedPA = users.find(u => u.id === newCenter.projectAdvisorId);
    const selectedAM = users.find(u => u.id === newCenter.actingManagerId);
    const selectedOC = users.find(u => u.id === newCenter.ocId);
    const selectedCG = users.find(u => u.id === newCenter.careGiverId);
    const selectedYP = users.find(u => u.id === newCenter.youthPreacherId);
    const selectedIM = users.find(u => u.id === newCenter.internalManagerId);
    const selectedMP = users.find(u => u.id === newCenter.morningProgramInChargeId);
    const selectedACC = users.find(u => u.id === newCenter.accountantId);
    const selectedKH = users.find(u => u.id === newCenter.kitchenHeadId);
    const selectedSI = users.find(u => u.id === newCenter.studyInChargeId);
    const selectedEA = users.find(u => u.id === newCenter.eventAdminId);

    const resolveNames = (ids: string[]) => ids.map(id => users.find(u => u.id === id)?.name || '');
    const pcNames = resolveNames(newCenter.preachingCoordinatorIds);
    const mentorNames = resolveNames(newCenter.mentorIds);
    const flNames = resolveNames(newCenter.frontlinerIds);
    const easyNames = resolveNames(newCenter.easyInchargeIds);
    const prernaNames = resolveNames(newCenter.prernaInchargeIds);

    const payload = {
      id: isEditing ? newCenter.id : undefined,
      name: newCenter.name,
      state: selectedTemple.state,
      city: selectedTemple.city,
      address: newCenter.address || selectedTemple.address,
      contact: newCenter.contact || undefined,
      temple_id: newCenter.templeId,
      temple_name: selectedTemple.name,
      project_manager_id: newCenter.projectManagerId || null,
      project_manager_name: selectedPM?.name || null,
      project_advisor_id: newCenter.projectAdvisorId || null,
      project_advisor_name: selectedPA?.name || null,
      acting_manager_id: newCenter.actingManagerId || null,
      acting_manager_name: selectedAM?.name || null,
      oc_id: newCenter.ocId || null,
      oc_name: selectedOC?.name || null,
      care_giver_id: newCenter.careGiverId || null,
      care_giver_name: selectedCG?.name || null,
      youth_preacher_id: newCenter.youthPreacherId || null,
      youth_preacher_name: selectedYP?.name || null,
      internal_manager_id: newCenter.internalManagerId || null,
      internal_manager_name: selectedIM?.name || null,
      preaching_coordinator_id: newCenter.preachingCoordinatorIds[0] || null,
      preaching_coordinator_name: pcNames[0] || null,
      preaching_coordinator_ids: newCenter.preachingCoordinatorIds,
      preaching_coordinator_names: pcNames,
      morning_program_in_charge_id: newCenter.morningProgramInChargeId || null,
      morning_program_in_charge_name: selectedMP?.name || null,
      mentor_id: newCenter.mentorIds[0] || null,
      mentor_name: mentorNames[0] || null,
      mentor_ids: newCenter.mentorIds,
      mentor_names: mentorNames,
      frontliner_id: newCenter.frontlinerIds[0] || null,
      frontliner_name: flNames[0] || null,
      frontliner_ids: newCenter.frontlinerIds,
      frontliner_names: flNames,
      accountant_id: newCenter.accountantId || null,
      accountant_name: selectedACC?.name || null,
      kitchen_head_id: newCenter.kitchenHeadId || null,
      kitchen_head_name: selectedKH?.name || null,
      study_in_charge_id: newCenter.studyInChargeId || null,
      study_in_charge_name: selectedSI?.name || null,
      event_admin_id: newCenter.eventAdminId || null,
      event_admin_name: selectedEA?.name || null,
      easy_incharge_ids: newCenter.easyInchargeIds,
      easy_incharge_names: easyNames,
      prerna_incharge_ids: newCenter.prernaInchargeIds,
      prerna_incharge_names: prernaNames
    };

    try {
      const url = isEditing ? '/api/centers/update' : '/api/centers/add';
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const result = await response.json();

      if (response.ok && result.success) {
        toast.success(isEditing ? 'Center updated successfully' : 'Center added successfully');
        setNewCenter({
          name: '', templeId: '', address: '', contact: '',
          projectManagerId: '', projectAdvisorId: '', actingManagerId: '',
          ocId: '', careGiverId: '', youthPreacherId: '',
          internalManagerId: '', preachingCoordinatorIds: [], morningProgramInChargeId: '',
          mentorIds: [], frontlinerIds: [], accountantId: '', kitchenHeadId: '',
          studyInChargeId: '', eventAdminId: '', easyInchargeIds: [], prernaInchargeIds: []
        });
        setMultiRoleSearch({});
        setIsEditing(false);
        setShowAddModal(false);
        loadCenters();
      } else {
        throw new Error(result.error || `Failed to ${isEditing ? 'update' : 'add'} center`);
      }
    } catch (err: any) {
      console.error(`Error ${isEditing ? 'updating' : 'adding'} center:`, err);
      setError(err.message || `Failed to ${isEditing ? 'update' : 'add'} center`);
      toast.error(err.message || `Failed to ${isEditing ? 'update' : 'add'} center`);
    }
  };



  const handleEditClick = (center: any) => {
    // Resolve temple ID if needed
    const matchedTemple = temples.find(t => t.id === center.temple_id || (center.temple_name && t.name?.toLowerCase() === center.temple_name?.toLowerCase()));

    const parseArr = (raw: any, fallbackId?: string): string[] => {
      let arr: string[] = [];
      if (Array.isArray(raw)) arr = raw;
      else if (typeof raw === 'string') {
        try { arr = JSON.parse(raw || '[]'); } catch { arr = []; }
      }
      if (arr.length === 0 && fallbackId) arr = [fallbackId];
      return arr.filter(Boolean);
    };

    const pcIds = parseArr(center.preaching_coordinator_ids, center.preaching_coordinator_id);
    const mIds = parseArr(center.mentor_ids, center.mentor_id);
    const flIds = parseArr(center.frontliner_ids, center.frontliner_id);
    const easyIds = parseArr(center.easy_incharge_ids, center.easy_incharge_id);
    const prernaIds = parseArr(center.prerna_incharge_ids, center.prerna_incharge_id);

    // Populate form with center data
    setNewCenter({
      id: center.id,
      name: center.name,
      templeId: matchedTemple ? matchedTemple.id : (center.temple_id || ''),
      address: center.address || '',
      contact: center.contact || '',
      projectManagerId: center.project_manager_id || '',
      projectAdvisorId: center.project_advisor_id || '',
      actingManagerId: center.acting_manager_id || '',
      ocId: center.oc_id || '',
      careGiverId: center.care_giver_id || '',
      youthPreacherId: center.youth_preacher_id || '',
      internalManagerId: center.internal_manager_id || '',
      preachingCoordinatorIds: pcIds,
      morningProgramInChargeId: center.morning_program_in_charge_id || '',
      mentorIds: mIds,
      frontlinerIds: flIds,
      accountantId: center.accountant_id || '',
      kitchenHeadId: center.kitchen_head_id || '',
      studyInChargeId: center.study_in_charge_id || '',
      eventAdminId: center.event_admin_id || '',
      easyInchargeIds: easyIds,
      prernaInchargeIds: prernaIds
    });
    setMultiRoleSearch({});

    const missingUsers: any[] = [];
    const checkAndAdd = (id: string | undefined | null, name: string | undefined | null) => {
      if (id && name && !users.some(u => u.id === id) && !missingUsers.some(u => u.id === id)) {
        missingUsers.push({ id, name, email: name + ' (Unlinked User)' });
      }
    };

    checkAndAdd(center.project_manager_id, center.project_manager_name);
    checkAndAdd(center.project_advisor_id, center.project_advisor_name);
    checkAndAdd(center.acting_manager_id, center.acting_manager_name);
    checkAndAdd(center.oc_id, center.oc_name);
    checkAndAdd(center.care_giver_id, center.care_giver_name);
    checkAndAdd(center.youth_preacher_id, center.youth_preacher_name);
    checkAndAdd(center.internal_manager_id, center.internal_manager_name);
    checkAndAdd(center.preaching_coordinator_id, center.preaching_coordinator_name);
    checkAndAdd(center.morning_program_in_charge_id, center.morning_program_in_charge_name);
    checkAndAdd(center.mentor_id, center.mentor_name);
    checkAndAdd(center.frontliner_id, center.frontliner_name);
    checkAndAdd(center.accountant_id, center.accountant_name);
    checkAndAdd(center.kitchen_head_id, center.kitchen_head_name);
    checkAndAdd(center.study_in_charge_id, center.study_in_charge_name);
    checkAndAdd(center.event_admin_id, center.event_admin_name);

    const checkArrAndAdd = (ids: string[], rawNames: any) => {
      let names: string[] = [];
      if (Array.isArray(rawNames)) names = rawNames;
      else if (typeof rawNames === 'string') {
        try { names = JSON.parse(rawNames || '[]'); } catch { names = []; }
      }
      ids.forEach((id, idx) => checkAndAdd(id, names[idx]));
    };
    checkArrAndAdd(pcIds, center.preaching_coordinator_names);
    checkArrAndAdd(mIds, center.mentor_names);
    checkArrAndAdd(flIds, center.frontliner_names);
    checkArrAndAdd(easyIds, center.easy_incharge_names);
    checkArrAndAdd(prernaIds, center.prerna_incharge_names);

    if (missingUsers.length > 0) {
      setUsers(prev => [...prev, ...missingUsers]);
    }

    setIsEditing(true);
    setShowAddModal(true);
  };

  const handleDeleteClick = (center: CenterData) => {
    setCenterToDelete(center);
    setShowDeleteModal(true);
  };

  const confirmDelete = async () => {
    if (!centerToDelete) return;

    try {
      const success = await deleteCenterFromLocal(centerToDelete.id);
      if (success) {
        toast.success('Center deleted successfully');
        loadCenters();
        setShowDeleteModal(false);
        setCenterToDelete(null);
      } else {
        setError('Failed to delete center');
        toast.error('Failed to delete center');
      }
    } catch (err: any) {
      setError(err.message || 'Failed to delete center');
      toast.error(err.message || 'Failed to delete center');
    }
  };

  if (loading) {
    return <div className="flex items-center justify-center h-64">Loading...</div>;
  }

  return (
    <div className="max-w-7xl mx-auto space-y-3.5 sm:space-y-7 px-2.5 sm:px-6 lg:px-8 py-3 sm:py-8 bg-gray-50/50 min-h-screen">
      {/* Header Section */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-orange-600 to-red-600 p-4 sm:p-8 shadow-lg">
        <div className="relative z-10 flex flex-row items-center justify-between gap-3 sm:gap-6">
          <div className="text-white min-w-0">
            <h1 className="text-xl sm:text-3xl font-extrabold tracking-tight truncate">Centers Management</h1>
            <p className="mt-0.5 sm:mt-2 text-orange-100 text-xs sm:text-lg truncate">Manage ISKCON centers across India</p>
          </div>
          <div className="flex gap-2 shrink-0">
            <button
              onClick={() => {
                setNewCenter({
                  name: '', templeId: '', address: '', contact: '',
                  projectManagerId: '', projectAdvisorId: '', actingManagerId: '',
                  ocId: '', careGiverId: '', youthPreacherId: '',
                  internalManagerId: '', preachingCoordinatorIds: [], morningProgramInChargeId: '',
                  mentorIds: [], frontlinerIds: [], accountantId: '', kitchenHeadId: '',
                  studyInChargeId: '', eventAdminId: '', easyInchargeIds: [], prernaInchargeIds: []
                });
                setMultiRoleSearch({});
                setIsEditing(false);
                setShowAddModal(true);
              }}
              className="px-3.5 py-2 sm:px-6 sm:py-3 bg-white text-orange-600 rounded-xl hover:bg-orange-50 transition-all font-bold text-xs sm:text-base flex items-center shadow-md hover:shadow-xl"
            >
              <Plus className="h-4 w-4 sm:h-5 sm:w-5 mr-1 sm:mr-2" />
              Add Center
            </button>
          </div>
        </div>
        {/* Decorative Circles */}
        <div className="absolute top-0 right-0 -mr-20 -mt-20 w-64 h-64 rounded-full bg-white/10 blur-3xl"></div>
        <div className="absolute bottom-0 left-0 -ml-20 -mb-20 w-64 h-64 rounded-full bg-orange-400/20 blur-3xl"></div>
      </div>

      {/* Statistics Cards (Compact 3-col on mobile) */}
      <div className="grid grid-cols-3 gap-2 sm:gap-5">
        <div className="bg-white rounded-xl sm:rounded-2xl shadow-sm border border-gray-100 p-2.5 sm:p-6 flex flex-col sm:flex-row items-center text-center sm:text-left hover:shadow-md transition-shadow">
          <div className="h-9 w-9 sm:h-14 sm:w-14 bg-blue-50 rounded-xl sm:rounded-2xl flex items-center justify-center mb-1.5 sm:mb-0 sm:mr-5 shadow-2xs shrink-0">
            <Building2 className="h-4 w-4 sm:h-7 sm:w-7 text-blue-600" />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] sm:text-sm font-semibold text-gray-500 uppercase tracking-wide truncate">Centers</p>
            <p className="text-lg sm:text-3xl font-bold text-gray-900 leading-tight">{totalCenters}</p>
          </div>
        </div>

        <div className="bg-white rounded-xl sm:rounded-2xl shadow-sm border border-gray-100 p-2.5 sm:p-6 flex flex-col sm:flex-row items-center text-center sm:text-left hover:shadow-md transition-shadow">
          <div className="h-9 w-9 sm:h-14 sm:w-14 bg-green-50 rounded-xl sm:rounded-2xl flex items-center justify-center mb-1.5 sm:mb-0 sm:mr-5 shadow-2xs shrink-0">
            <MapPin className="h-4 w-4 sm:h-7 sm:w-7 text-green-600" />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] sm:text-sm font-semibold text-gray-500 uppercase tracking-wide truncate">Cities</p>
            <p className="text-lg sm:text-3xl font-bold text-gray-900 leading-tight">{totalCities}</p>
          </div>
        </div>

        <div className="bg-white rounded-xl sm:rounded-2xl shadow-sm border border-gray-100 p-2.5 sm:p-6 flex flex-col sm:flex-row items-center text-center sm:text-left hover:shadow-md transition-shadow">
          <div className="h-9 w-9 sm:h-14 sm:w-14 bg-purple-50 rounded-xl sm:rounded-2xl flex items-center justify-center mb-1.5 sm:mb-0 sm:mr-5 shadow-2xs shrink-0">
            <Users className="h-4 w-4 sm:h-7 sm:w-7 text-purple-600" />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] sm:text-sm font-semibold text-gray-500 uppercase tracking-wide truncate">States</p>
            <p className="text-lg sm:text-3xl font-bold text-gray-900 leading-tight">{totalStates}</p>
          </div>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg flex items-center">
          <AlertCircle className="h-5 w-5 mr-2" />
          {error}
        </div>
      )}

      {/* Search and Filter */}
      <div className="bg-white p-3 sm:p-6 rounded-xl shadow-sm border border-gray-100 space-y-2.5 sm:space-y-4">
        <div className="flex flex-col lg:flex-row gap-3 sm:gap-4">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-gray-400" />
            <input
              type="text"
              placeholder="Search centers by name, city, state, or temple..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 sm:py-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-orange-500 focus:border-transparent text-sm sm:text-base text-gray-900 placeholder-gray-400 bg-gray-50/50 hover:bg-white transition-colors"
            />
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs font-semibold text-gray-500 uppercase tracking-wide whitespace-nowrap">Sort By:</span>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="w-full sm:w-auto px-3 py-2.5 border border-gray-200 rounded-xl focus:ring-2 focus:ring-orange-500 text-sm bg-gray-50/50 text-gray-700 hover:bg-white cursor-pointer transition-colors"
            >
              <option value="name-asc">Name (A-Z)</option>
              <option value="name-desc">Name (Z-A)</option>
              <option value="temple-asc">Temple (A-Z)</option>
              <option value="temple-desc">Temple (Z-A)</option>
              <option value="city-asc">City (A-Z)</option>
              <option value="city-desc">City (Z-A)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-gray-100">
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wider">Filter State</label>
            <select
              value={selectedState}
              onChange={(e) => setSelectedState(e.target.value)}
              className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:ring-2 focus:ring-orange-500 text-sm bg-gray-50/50 text-gray-700 hover:bg-white cursor-pointer transition-colors"
            >
              <option value="All">All States</option>
              {uniqueStates.map(state => (
                <option key={state} value={state}>{state}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wider">Filter City</label>
            <select
              value={selectedCity}
              onChange={(e) => setSelectedCity(e.target.value)}
              className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:ring-2 focus:ring-orange-500 text-sm bg-gray-50/50 text-gray-700 hover:bg-white cursor-pointer transition-colors"
            >
              <option value="All">All Cities</option>
              {uniqueCities.map(city => (
                <option key={city} value={city}>{city}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wider">Filter Temple</label>
            <select
              value={selectedTemple}
              onChange={(e) => setSelectedTemple(e.target.value)}
              className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:ring-2 focus:ring-orange-500 text-sm bg-gray-50/50 text-gray-700 hover:bg-white cursor-pointer transition-colors"
            >
              <option value="All">All Temples</option>
              {uniqueTemples.map(temple => (
                <option key={temple} value={temple}>{temple}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Import Section - Only for Super Admin (Role 8) */}
      {isSuperAdmin && (
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="p-4 border-b border-gray-100 bg-gray-50 flex items-center justify-between cursor-pointer" onClick={() => setImporting(!importing)}>
            <div className="flex items-center">
              <FileSpreadsheet className="h-5 w-5 text-gray-500 mr-2" />
              <h3 className="font-semibold text-gray-700">Bulk Import via Excel</h3>
            </div>
            <span className="text-xs text-primary-600 font-medium">Click to expand</span>
          </div>

          {importing && (
            <div className="p-6 animate-in slide-in-from-top-2 duration-200">
              <div className="space-y-4">
                <div>
                  <label htmlFor="excel-file" className="block text-sm font-medium text-gray-700 mb-2">
                    Select Excel File (.xlsx or .xls)
                  </label>
                  <div className="flex items-center space-x-4">
                    <label className="flex-1 cursor-pointer">
                      <input
                        id="excel-file"
                        type="file"
                        accept=".xlsx,.xls"
                        onChange={handleFileChange}
                        className="hidden"
                      />
                      <div className="flex items-center justify-center px-6 py-4 border-2 border-dashed border-gray-300 rounded-lg hover:border-primary-500 transition-colors bg-gray-50 hover:bg-white">
                        <Upload className="h-8 w-8 text-gray-400 mr-3" />
                        <span className="text-gray-600">
                          {file ? file.name : 'Click to select Excel file'}
                        </span>
                      </div>
                    </label>
                  </div>
                </div>

                <div className="bg-blue-50 p-4 rounded-lg">
                  <p className="text-sm text-blue-800 mb-2 font-medium">Excel Format Guide:</p>
                  <ul className="list-disc list-inside text-sm text-blue-700 space-y-1">
                    <li><strong>name</strong> (required) - Center name</li>
                    <li><strong>state</strong> (required) - State name</li>
                    <li><strong>city</strong> (required) - City name</li>
                    <li><strong>address</strong> (optional) - Center address</li>
                    <li><strong>contact</strong> (optional) - Contact information</li>
                  </ul>
                </div>

                {importing && progress.total > 0 && (
                  <div className="space-y-2">
                    <div className="flex justify-between text-sm text-gray-600">
                      <span>Processing: {progress.processed} / {progress.total}</span>
                      <span>Errors: {progress.errors}</span>
                    </div>
                    <div className="w-full bg-gray-200 rounded-full h-2">
                      <div
                        className="bg-primary-600 h-2 rounded-full transition-all"
                        style={{ width: `${(progress.processed / progress.total) * 100}%` }}
                      />
                    </div>
                  </div>
                )}

                <button
                  onClick={handleImport}
                  disabled={!file}
                  className="w-full bg-primary-600 text-white py-2.5 rounded-lg font-semibold hover:bg-primary-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center shadow-sm"
                >
                  <Upload className="h-5 w-5 mr-2" />
                  Start Import
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Centers Table */}
      <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50/80 backdrop-blur-sm sticky top-0">
              <tr>
                <th className="px-6 py-5 text-left text-xs font-bold text-gray-500 uppercase tracking-wider">Name & Temple</th>
                <th className="px-6 py-5 text-left text-xs font-bold text-gray-500 uppercase tracking-wider">Location</th>
                <th className="px-6 py-5 text-left text-xs font-bold text-gray-500 uppercase tracking-wider">Address</th>
                <th className="px-6 py-5 text-right text-xs font-bold text-gray-500 uppercase tracking-wider">Actions</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-100">
              {paginatedCenters.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-6 py-12 text-center text-gray-500">
                    <div className="flex flex-col items-center justify-center">
                      <div className="h-16 w-16 bg-gray-50 rounded-full flex items-center justify-center mb-4">
                        <Building2 className="h-8 w-8 text-gray-400" />
                      </div>
                      <p className="text-xl font-semibold text-gray-900">No centers found</p>
                      <p className="text-gray-500 mt-2">Try adjusting your search or add a new center.</p>
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedCenters.map((center) => (
                  <tr key={center.id} className="hover:bg-orange-50/30 transition-colors group">
                    <td className="px-6 py-4">
                      <div className="flex flex-col">
                        <div className="text-sm font-bold text-gray-900 group-hover:text-orange-700 transition-colors">{center.name}</div>
                        {/* @ts-ignore - using dynamic property */}
                        {center.temple_name && (
                          <div className="flex items-center mt-1">
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-orange-100 text-orange-800">
                              <Building2 className="w-3 h-3 mr-1" />
                              {center.temple_name}
                            </span>
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="text-sm font-medium text-gray-900">{center.city}</div>
                      <div className="text-xs text-gray-500 bg-gray-100 inline-block px-2 py-0.5 rounded mt-1">{center.state}</div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="text-sm text-gray-500 line-clamp-2 max-w-xs leading-relaxed" title={center.address || ''}>
                        {center.address || <span className="text-gray-300 italic">No address provided</span>}
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                      <div className="flex justify-end gap-2">
                        <button
                          onClick={() => handleEditClick(center)}
                          className="text-gray-400 hover:text-blue-600 transition-colors p-2 rounded-full hover:bg-blue-50"
                          title="Edit Center"
                        >
                          <Edit2 className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => handleDeleteClick(center)}
                          className="text-gray-400 hover:text-red-600 transition-colors p-2 rounded-full hover:bg-red-50"
                          title="Delete Center"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Controls */}
        {filteredCenters.length > 0 && (
          <div className="px-6 py-4 border-t border-gray-200 flex flex-col sm:flex-row items-center justify-between gap-4 bg-gray-50">
            <div className="flex flex-col sm:flex-row sm:items-center gap-4 text-sm text-gray-500">
              <div>
                Showing <span className="font-medium">{(currentPage - 1) * itemsPerPage + 1}</span> to <span className="font-medium">{Math.min(currentPage * itemsPerPage, filteredCenters.length)}</span> of <span className="font-medium">{filteredCenters.length}</span> results
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs">Show:</span>
                <select
                  value={itemsPerPage}
                  onChange={(e) => {
                    setItemsPerPage(Number(e.target.value));
                    setCurrentPage(1);
                  }}
                  className="px-2 py-1 border border-gray-300 rounded bg-white text-xs text-gray-700 focus:outline-none focus:ring-1 focus:ring-orange-500 cursor-pointer transition-colors"
                >
                  <option value={10}>10</option>
                  <option value={30}>30</option>
                  <option value={50}>50</option>
                </select>
                <span className="text-xs">per page</span>
              </div>
            </div>

            {totalPages > 1 && (
              <div className="flex gap-2">
                <button
                  onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                  disabled={currentPage === 1}
                  className="px-3 py-1 border border-gray-300 rounded-md text-sm font-medium text-gray-700 bg-white hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  Previous
                </button>
                <button
                  onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                  disabled={currentPage === totalPages}
                  className="px-3 py-1 border border-gray-300 rounded-md text-sm font-medium text-gray-700 bg-white hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  Next
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Add Center Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black bg-opacity-60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl transform transition-all scale-100 animate-in zoom-in-95 duration-200 max-h-[92vh] overflow-y-auto border border-gray-100">

            {/* Colorful Header */}
            <div className="bg-gradient-to-r from-orange-500 to-red-600 px-4 py-3 sm:px-6 sm:py-4 flex items-center justify-between sticky top-0 z-10">
              <div>
                <h2 className="text-base sm:text-xl font-bold text-white">{isEditing ? 'Edit Center' : 'Add New Center'}</h2>
                <p className="text-orange-100 text-xs sm:text-sm mt-0.5">{isEditing ? 'Update the details for this center.' : 'Enter the details for the new ISKCON center.'}</p>
              </div>
              <button
                onClick={() => setShowAddModal(false)}
                className="text-white/80 hover:text-white transition-colors p-1.5 rounded-full hover:bg-white/10"
              >
                <X className="h-5 w-5 sm:h-6 sm:w-6" />
              </button>
            </div>

            <div className="p-3.5 sm:p-5">
              <form onSubmit={handleAddCenter} className="space-y-3.5 sm:space-y-4">

                {/* Section: Basic Info */}
                <div className="bg-gray-50/50 p-3 sm:p-4 rounded-xl border border-gray-100">
                  <h3 className="text-xs sm:text-sm font-semibold text-gray-900 mb-2.5 flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-orange-500" /> Center Details
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 sm:gap-3.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-700 mb-1 uppercase tracking-wider">
                        Center Name <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        value={newCenter.name}
                        onChange={(e) => setNewCenter({ ...newCenter, name: e.target.value })}
                        required
                        placeholder="e.g. Bhaktivedanta Youth Post"
                        className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 text-gray-900 bg-white placeholder-gray-400 text-sm transition-all"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-gray-700 mb-1.5 uppercase tracking-wider">
                        Associated Temple <span className="text-red-500">*</span>
                      </label>
                      <SearchableSelect
                        options={templeOptions}
                        value={newCenter.templeId || ''}
                        onChange={(val) => setNewCenter({ ...newCenter, templeId: val })}
                        placeholder="Search & Select Temple..."
                        valueProperty="id"
                        className="w-full"
                      />
                      <p className="text-[10px] text-gray-400 mt-1 pl-1">
                        Location: {temples.find(t => t.id === newCenter.templeId)?.city || '-'}, {temples.find(t => t.id === newCenter.templeId)?.state || '-'}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Section: Management Team */}
                <div className="bg-orange-50/30 p-3 sm:p-4 rounded-xl border border-orange-100/50">
                  <h3 className="text-xs sm:text-sm font-semibold text-gray-900 mb-2.5 flex items-center gap-2">
                    <Users className="h-4 w-4 text-orange-500" /> Management Team
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 sm:gap-3.5">
                    {/* Project Manager - Mandatory */}
                    <div className="md:col-span-2">
                      <label className="block text-xs font-semibold text-gray-700 mb-1.5 uppercase tracking-wider">
                        Project Manager {isSuperAdmin ? <span className="text-gray-400 font-normal normal-case">(Optional)</span> : <span className="text-red-500">*</span>}
                      </label>
                      <SearchableSelect
                        options={users}
                        value={newCenter.projectManagerId || ''}
                        onChange={(val) => setNewCenter({ ...newCenter, projectManagerId: val })}
                        placeholder="Search & Select Project Manager..."
                        valueProperty="id"
                        allowClear
                        allowNone
                        className="w-full"
                      />
                    </div>

                    {/* Project Advisor - Optional */}
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 mb-1.5 uppercase tracking-wider">
                        Project Advisor <span className="text-gray-400 font-normal normal-case">(Optional)</span>
                      </label>
                      <SearchableSelect
                        options={users}
                        value={newCenter.projectAdvisorId || ''}
                        onChange={(val) => setNewCenter({ ...newCenter, projectAdvisorId: val })}
                        placeholder="Search Advisor..."
                        valueProperty="id"
                        allowClear
                        allowNone
                        className="w-full"
                      />
                    </div>

                    {/* Acting Manager - Optional */}
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 mb-1.5 uppercase tracking-wider">
                        Acting Manager <span className="text-gray-400 font-normal normal-case">(Optional)</span>
                      </label>
                      <SearchableSelect
                        options={users}
                        value={newCenter.actingManagerId || ''}
                        onChange={(val) => setNewCenter({ ...newCenter, actingManagerId: val })}
                        placeholder="Search Manager..."
                        valueProperty="id"
                        allowClear
                        allowNone
                        className="w-full"
                      />
                    </div>

                    {/* OC (17) - Optional */}
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 mb-1.5 uppercase tracking-wider">
                        OC (17) <span className="text-gray-400 font-normal normal-case">(Optional)</span>
                      </label>
                      <SearchableSelect
                        options={users}
                        value={newCenter.ocId || ''}
                        onChange={(val) => setNewCenter({ ...newCenter, ocId: val })}
                        placeholder="Search OC..."
                        valueProperty="id"
                        allowClear
                        allowNone
                        className="w-full"
                      />
                    </div>
                  </div>
                </div>

                {/* Section: Service Team & Operational Roles */}
                <div className="bg-blue-50/30 p-4 rounded-xl border border-blue-100/50 space-y-5">
                  <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
                    <CheckCircle className="h-4 w-4 text-blue-500" /> Service Team &amp; Operational Roles
                  </h3>

                  {/* Single-Lead Roles */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {[
                      { key: 'careGiverId' as const, label: 'Care Giver (20)' },
                      { key: 'youthPreacherId' as const, label: 'Youth Preacher (21)' },
                      { key: 'internalManagerId' as const, label: 'Internal Manager (22)' },
                      { key: 'morningProgramInChargeId' as const, label: 'Morning Program IC (24)' },
                      { key: 'accountantId' as const, label: 'Accountant (27)' },
                      { key: 'kitchenHeadId' as const, label: 'Kitchen Head (28)' },
                      { key: 'studyInChargeId' as const, label: 'Study In-charge (29)' },
                      { key: 'eventAdminId' as const, label: 'Event Admin (30)' },
                    ].map((roleDef) => (
                      <div key={roleDef.key}>
                        <label className="block text-xs font-semibold text-gray-700 mb-1.5 uppercase tracking-wider">
                          {roleDef.label}
                        </label>
                        <SearchableSelect
                          options={users}
                          value={(newCenter as any)[roleDef.key] || ''}
                          onChange={(val) => setNewCenter({ ...newCenter, [roleDef.key]: val })}
                          placeholder="Search..."
                          valueProperty="id"
                          allowClear
                          allowNone
                          className="w-full"
                        />
                      </div>
                    ))}
                  </div>

                  {/* Multi-User Roles (Tick-box Selection) */}
                  <div className="pt-3 border-t border-blue-100/80 space-y-4">
                    <div className="text-xs font-bold text-teal-800 uppercase tracking-wider flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5 text-teal-600" />
                      <span>Multi-User Roles (Tick-Box Selection)</span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {[
                        { key: 'preachingCoordinatorIds' as const, label: 'Preaching Coord. (23)' },
                        { key: 'mentorIds' as const, label: 'Mentor (25)' },
                        { key: 'frontlinerIds' as const, label: 'Frontliner (26)' },
                        { key: 'easyInchargeIds' as const, label: 'Easy Incharge (32)' },
                        { key: 'prernaInchargeIds' as const, label: 'Prerna Incharge (33)' },
                      ].map((multiDef) => {
                        const selectedIds: string[] = newCenter[multiDef.key] || [];
                        const q = (multiRoleSearch[multiDef.key] || '').trim().toLowerCase();
                        const filtered = q
                          ? users.filter(u =>
                            (u.name || '').toLowerCase().includes(q) ||
                            (u.email || '').toLowerCase().includes(q)
                          )
                          : users;

                        return (
                          <div key={multiDef.key} className="bg-white rounded-xl border border-slate-200 p-3 space-y-2.5 shadow-2xs">
                            <div className="flex items-center justify-between gap-2">
                              <label className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                                {multiDef.label}
                              </label>
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${selectedIds.length > 0 ? 'bg-teal-100 text-teal-800' : 'bg-slate-100 text-slate-500'
                                }`}>
                                {selectedIds.length} Selected
                              </span>
                            </div>

                            {/* Search input */}
                            <div className="relative">
                              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                              <input
                                type="text"
                                value={multiRoleSearch[multiDef.key] || ''}
                                onChange={(e) => setMultiRoleSearch(prev => ({ ...prev, [multiDef.key]: e.target.value }))}
                                placeholder="Search devotee..."
                                className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 outline-none focus:border-teal-500 focus:bg-white"
                              />
                            </div>

                            {/* Scrollable tick-box list */}
                            <div className="max-h-40 overflow-y-auto space-y-1 pr-1 rounded-lg border border-slate-100 bg-slate-50/50 p-1.5">
                              {filtered.length === 0 ? (
                                <p className="text-[11px] text-slate-400 text-center py-3">No matching users</p>
                              ) : (
                                filtered.map(u => {
                                  const checked = selectedIds.includes(u.id);
                                  return (
                                    <label
                                      key={u.id}
                                      className={`flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg cursor-pointer transition-colors ${checked ? 'bg-teal-50 text-teal-900 border border-teal-200' : 'bg-white hover:bg-slate-100 text-slate-700'
                                        }`}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => {
                                          const nextIds = checked
                                            ? selectedIds.filter(id => id !== u.id)
                                            : [...selectedIds, u.id];
                                          setNewCenter({ ...newCenter, [multiDef.key]: nextIds });
                                        }}
                                        className="w-3.5 h-3.5 rounded border-slate-300 text-teal-600 focus:ring-teal-500 shrink-0"
                                      />
                                      <span className="text-xs font-semibold truncate">{u.name}</span>
                                    </label>
                                  );
                                })
                              )}
                            </div>

                            {/* Selected chips */}
                            {selectedIds.length > 0 && (
                              <div className="flex flex-wrap gap-1 pt-0.5">
                                {selectedIds.map(id => {
                                  const u = users.find(x => x.id === id);
                                  return (
                                    <span
                                      key={id}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 bg-teal-100 text-teal-800 rounded-full text-[10px] font-bold"
                                    >
                                      <span className="truncate max-w-[120px]">{u?.name || 'User'}</span>
                                      <button
                                        type="button"
                                        onClick={() => setNewCenter({ ...newCenter, [multiDef.key]: selectedIds.filter(x => x !== id) })}
                                        className="text-teal-600 hover:text-rose-600"
                                      >
                                        <X className="w-3 h-3" />
                                      </button>
                                    </span>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Section: Address */}
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1.5 uppercase tracking-wider">
                    Address <span className="text-gray-400 font-normal normal-case">(Optional)</span>
                  </label>
                  <textarea
                    value={newCenter.address}
                    onChange={(e) => setNewCenter({ ...newCenter, address: e.target.value })}
                    rows={2}
                    placeholder="Enter full address. If left blank, it will be associated with the temple's location."
                    className="w-full px-4 py-2.5 border border-gray-200 rounded-lg focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 text-gray-900 bg-white placeholder-gray-400 text-sm transition-all"
                  />
                </div>

                <div className="pt-4 flex gap-3 justify-end border-t border-gray-100 mt-2">
                  <button
                    type="button"
                    onClick={() => setShowAddModal(false)}
                    className="px-5 py-2.5 bg-white border border-gray-200 text-gray-700 font-medium rounded-lg hover:bg-gray-50 hover:text-gray-900 transition-colors focus:outline-none focus:ring-2 focus:ring-gray-200"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-6 py-2.5 bg-gradient-to-r from-orange-600 to-red-600 text-white font-medium rounded-lg hover:from-orange-700 hover:to-red-700 transition-all shadow-md hover:shadow-lg focus:outline-none focus:ring-2 focus:ring-orange-500 focus:ring-offset-2"
                  >
                    {isEditing ? 'Update Center' : 'Create Center'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {showDeleteModal && centerToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black bg-opacity-50 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-md transform transition-all scale-100 animate-in zoom-in-95 duration-200">
            <div className="p-6">
              <div className="flex items-center justify-between mb-4">
                <div className="h-10 w-10 bg-red-100 rounded-full flex items-center justify-center">
                  <Trash2 className="h-6 w-6 text-red-600" />
                </div>
                <button
                  onClick={() => setShowDeleteModal(false)}
                  className="text-gray-400 hover:text-gray-500 transition-colors"
                >
                  <X className="h-6 w-6" />
                </button>
              </div>

              <h3 className="text-xl font-bold text-gray-900 mb-2">
                Delete Center?
              </h3>

              <p className="text-gray-600 mb-6">
                Are you sure you want to delete <span className="font-semibold text-gray-900">{centerToDelete.name}</span>?
                This action cannot be undone.
              </p>

              <div className="flex gap-3 justify-end">
                <button
                  type="button"
                  onClick={() => setShowDeleteModal(false)}
                  className="px-4 py-2 bg-gray-100 text-gray-700 font-medium rounded-lg hover:bg-gray-200 transition-colors focus:outline-none focus:ring-2 focus:ring-gray-300"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={confirmDelete}
                  className="px-4 py-2 bg-red-600 text-white font-medium rounded-lg hover:bg-red-700 transition-colors focus:outline-none focus:ring-2 focus:ring-red-500 shadow-sm"
                >
                  Delete Center
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
