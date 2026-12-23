import React, { useState, useEffect } from 'react';
import { db } from '../firebase';
import { collection, onSnapshot, doc, updateDoc, deleteDoc, setDoc } from 'firebase/firestore';
import { UserProfile, UserRole } from '../types';
import { logFirebaseWriteStart, logFirebaseWriteSuccess, logFirebaseWriteError } from '../utils/firestoreLogger';
import ConfirmDialog from './ConfirmDialog';
import { useEscapeKey } from '../hooks/useEscapeKey';
import { 
  X, 
  Search, 
  Shield, 
  User, 
  UserCheck, 
  Trash2, 
  ShieldAlert,
  BarChart3,
  LayoutGrid,
  TrendingUp,
  Calendar,
  FileSpreadsheet,
  Lock,
  Unlock,
  Sliders,
  Mail,
  Clock
} from 'lucide-react';

function formatLastVisited(lastVisitedAt?: string, createdAt?: string) {
  const targetDate = lastVisitedAt || createdAt;
  if (!targetDate) {
    return { text: 'No visit recorded', isOnline: false, fullDate: 'Never recorded' };
  }
  try {
    const todayStr = new Date().toISOString().split('T')[0];
    const targetDateStr = targetDate.split('T')[0];
    
    // Visited today
    if (targetDateStr === todayStr) {
      const displayDate = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
      return { 
        text: 'Active today', 
        isOnline: true, 
        fullDate: `Today (${displayDate})` 
      };
    }

    const todayDateObj = new Date(todayStr);
    const targetDateObj = new Date(targetDateStr);
    const diffDays = Math.round((todayDateObj.getTime() - targetDateObj.getTime()) / (1000 * 60 * 60 * 24));

    const formattedDate = targetDateObj.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });

    if (diffDays === 1) {
      return { text: 'Yesterday', isOnline: false, fullDate: `Yesterday (${formattedDate})` };
    } else if (diffDays > 1 && diffDays < 7) {
      return { text: `${diffDays}d ago`, isOnline: false, fullDate: formattedDate };
    } else {
      return { text: formattedDate, isOnline: false, fullDate: formattedDate };
    }
  } catch {
    return { text: 'Unknown', isOnline: false, fullDate: '' };
  }
}

interface UserManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUserId: string;
}

export default function UserManagementModal({ isOpen, onClose, currentUserId }: UserManagementModalProps) {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Administration contact state
  const [adminContact, setAdminContact] = useState<string>('purchasing.fsa@gmail.com');
  const [isSavingContact, setIsSavingContact] = useState(false);
  const [contactSuccessMsg, setContactSuccessMsg] = useState<string | null>(null);

  // Custom permissions sub-popup state
  const [selectedPermissionsUser, setSelectedPermissionsUser] = useState<UserProfile | null>(null);
  const [editAllowedTabs, setEditAllowedTabs] = useState<string[]>([]);
  const [editIsReadOnly, setEditIsReadOnly] = useState<boolean>(false);
  const [pendingDeleteUser, setPendingDeleteUser] = useState<{
    uid: string;
    email: string;
  } | null>(null);

  useEscapeKey(onClose, isOpen);
  useEscapeKey(() => setSelectedPermissionsUser(null), Boolean(isOpen && selectedPermissionsUser));

  useEffect(() => {
    if (!isOpen) return;

    // Listen for custom admin contact settings
    const unsubContact = onSnapshot(doc(db, 'settings', 'system'), (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.data();
        if (data && data.adminContact) {
          setAdminContact(data.adminContact);
        }
      }
    }, (err) => {
      console.warn("Could not load administration contact email:", err);
    });

    const unsubscribe = onSnapshot(collection(db, 'users'), (snapshot) => {
      const usersList: UserProfile[] = [];
      snapshot.forEach((doc) => {
        usersList.push(doc.data() as UserProfile);
      });
      // Sort users: admins first, then editors, then viewers
      usersList.sort((a, b) => {
        const roleWeight = { admin: 3, editor: 2, viewer: 1 };
        const wA = roleWeight[a.role] || 1;
        const wB = roleWeight[b.role] || 1;
        if (wB !== wA) return wB - wA;
        return a.email.localeCompare(b.email);
      });
      setUsers(usersList);
    }, (err) => {
      console.error("Error loading users:", err);
      setError("Failed to load user directories. Check your network or permissions.");
    });

    return () => {
      unsubContact();
      unsubscribe();
    };
  }, [isOpen]);

  // Sync sub-popup state when a user is selected
  useEffect(() => {
    if (selectedPermissionsUser) {
      const isTargetAdmin = selectedPermissionsUser.role === 'admin';
      const baseTabs = selectedPermissionsUser.allowedTabs || 
        (selectedPermissionsUser.role === 'viewer' 
          ? ['dashboard', 'report', 'calendar_report', 'analysis_report', 'plan_vs_actual_qty', 'fabric_usage', 'model_catalogue', 'order_trend', 'fg_eta'] 
          : isTargetAdmin
            ? ['dashboard', 'board', 'report', 'calendar', 'calendar_report', 'analysis_report', 'plan_vs_actual_qty', 'fabric_usage', 'model_catalogue', 'order_trend', 'fg_eta', 'conclusion']
            : ['dashboard', 'board', 'report', 'calendar', 'calendar_report', 'analysis_report', 'plan_vs_actual_qty', 'fabric_usage', 'model_catalogue', 'order_trend', 'fg_eta']);
      let hydratedTabs = [...baseTabs];
      if (
        !hydratedTabs.includes('order_trend') &&
        !selectedPermissionsUser.orderTrendExplicitlySet &&
        (isTargetAdmin || hydratedTabs.includes('model_catalogue'))
      ) {
        hydratedTabs.push('order_trend');
      }
      if (
        !hydratedTabs.includes('fabric_usage') &&
        !selectedPermissionsUser.fabricUsageExplicitlySet &&
        (isTargetAdmin || hydratedTabs.includes('model_catalogue') || hydratedTabs.includes('plan_vs_actual_qty') || hydratedTabs.includes('order_trend'))
      ) {
        hydratedTabs.push('fabric_usage');
      }
      if (isTargetAdmin) {
        if (!hydratedTabs.includes('conclusion') && !selectedPermissionsUser.conclusionExplicitlySet) {
          hydratedTabs.push('conclusion');
        }
      } else {
        hydratedTabs = hydratedTabs.filter(t => t !== 'conclusion');
      }
      setEditAllowedTabs(hydratedTabs);
      setEditIsReadOnly(
        selectedPermissionsUser.isReadOnly !== undefined 
          ? selectedPermissionsUser.isReadOnly 
          : selectedPermissionsUser.role === 'viewer'
      );
    }
  }, [selectedPermissionsUser]);

  const handleRoleChange = async (targetUid: string, newRole: UserRole) => {
    if (targetUid === currentUserId) {
      alert("You cannot change your own role to prevent self-lockout.");
      return;
    }

    // Auto-set standard allowed tabs and isReadOnly defaults when swapping roles
    const defaultAllowedTabs = newRole === 'viewer' 
      ? ['dashboard', 'report', 'calendar_report', 'analysis_report', 'plan_vs_actual_qty', 'fabric_usage', 'model_catalogue', 'order_trend', 'fg_eta'] 
      : newRole === 'admin'
        ? ['dashboard', 'board', 'report', 'calendar', 'calendar_report', 'analysis_report', 'plan_vs_actual_qty', 'fabric_usage', 'model_catalogue', 'order_trend', 'fg_eta', 'conclusion']
        : ['dashboard', 'board', 'report', 'calendar', 'calendar_report', 'analysis_report', 'plan_vs_actual_qty', 'fabric_usage', 'model_catalogue', 'order_trend', 'fg_eta'];
    const defaultIsReadOnly = newRole === 'viewer';

    const logId = logFirebaseWriteStart({
      path: `users/${targetUid}`,
      type: 'updateDoc',
      caller: 'UserManagementModal.handleChangeRole',
      summary: `Change role of user to ${newRole}`,
      payload: { role: newRole, allowedTabs: defaultAllowedTabs, isReadOnly: defaultIsReadOnly }
    });

    try {
      const userRef = doc(db, 'users', targetUid);

      await updateDoc(userRef, { 
        role: newRole,
        allowedTabs: defaultAllowedTabs,
        isReadOnly: defaultIsReadOnly,
        orderTrendExplicitlySet: true,
        fabricUsageExplicitlySet: true,
        conclusionExplicitlySet: true
      });
      logFirebaseWriteSuccess(logId);
    } catch (err: any) {
      logFirebaseWriteError(logId, err);
      console.warn("Error updating user role:", err);
      if (err?.code === 'resource-exhausted' || (err?.message && (err.message.includes('Quota') || err.message.includes('quota')))) {
        try { localStorage.setItem('farrasi_quota_exceeded', 'true'); } catch (e) {}
        alert("Firestore daily free write quota is reached for today. Changes will resume saving to cloud after daily quota resets at midnight PST.");
      } else {
        alert(`Failed to update role: ${err.message || err}`);
      }
    }
  };

  const handleSavePermissions = async () => {
    if (!selectedPermissionsUser) return;
    const sanitizedTabs = selectedPermissionsUser.role === 'admin'
      ? editAllowedTabs
      : editAllowedTabs.filter(t => t !== 'conclusion');
    const logId = logFirebaseWriteStart({
      path: `users/${selectedPermissionsUser.uid}`,
      type: 'updateDoc',
      caller: 'UserManagementModal.handleSavePermissions',
      summary: `Update permissions for ${selectedPermissionsUser.email}`,
      payload: { allowedTabs: sanitizedTabs, isReadOnly: editIsReadOnly }
    });
    try {
      const userRef = doc(db, 'users', selectedPermissionsUser.uid);
      await updateDoc(userRef, {
        allowedTabs: sanitizedTabs,
        isReadOnly: editIsReadOnly,
        orderTrendExplicitlySet: true,
        fabricUsageExplicitlySet: true,
        conclusionExplicitlySet: true
      });
      logFirebaseWriteSuccess(logId);
      setSelectedPermissionsUser(null);
    } catch (err: any) {
      logFirebaseWriteError(logId, err);
      console.warn("Error saving custom permissions:", err);
      if (err?.code === 'resource-exhausted' || (err?.message && (err.message.includes('Quota') || err.message.includes('quota')))) {
        try { localStorage.setItem('farrasi_quota_exceeded', 'true'); } catch (e) {}
        alert("Firestore daily free write quota is reached for today. Permissions cannot be written to cloud until quota resets at midnight PST.");
      } else {
        alert(`Failed to save permissions: ${err.message || err}`);
      }
    }
  };

  const handleUpdateContact = async () => {
    setIsSavingContact(true);
    setContactSuccessMsg(null);
    const logId = logFirebaseWriteStart({
      path: 'settings/system',
      type: 'setDoc',
      caller: 'UserManagementModal.handleUpdateContact',
      summary: `Update admin contact to ${adminContact}`,
      payload: { adminContact }
    });
    try {
      await setDoc(doc(db, 'settings', 'system'), { adminContact }, { merge: true });
      logFirebaseWriteSuccess(logId);
      setContactSuccessMsg("Administration contact updated successfully.");
      setTimeout(() => setContactSuccessMsg(null), 3000);
    } catch (err: any) {
      logFirebaseWriteError(logId, err);
      console.warn("Error saving admin contact:", err);
      if (err?.code === 'resource-exhausted' || (err?.message && (err.message.includes('Quota') || err.message.includes('quota')))) {
        try { localStorage.setItem('farrasi_quota_exceeded', 'true'); } catch (e) {}
        alert("Firestore daily free write quota is reached for today. Admin contact cannot be updated until quota resets at midnight PST.");
      } else {
        alert(`Failed to save contact email: ${err.message || err}`);
      }
    } finally {
      setIsSavingContact(false);
    }
  };

  const handleDeleteUser = (targetUid: string, targetEmail: string) => {
    if (targetUid === currentUserId) {
      setError('You cannot delete your own account.');
      return;
    }
    setPendingDeleteUser({ uid: targetUid, email: targetEmail });
  };

  const executeDeleteUser = async (targetUid: string, targetEmail: string) => {
    setPendingDeleteUser(null);

    const logId = logFirebaseWriteStart({
      path: `users/${targetUid}`,
      type: 'deleteDoc',
      caller: 'UserManagementModal.handleDeleteUser',
      summary: `Delete user profile for ${targetEmail}`
    });

    try {
      const userRef = doc(db, 'users', targetUid);
      await deleteDoc(userRef);
      logFirebaseWriteSuccess(logId);
    } catch (err: any) {
      logFirebaseWriteError(logId, err);
      console.warn("Error deleting user profile:", err);
      if (err?.code === 'resource-exhausted' || (err?.message && (err.message.includes('Quota') || err.message.includes('quota')))) {
        try { localStorage.setItem('farrasi_quota_exceeded', 'true'); } catch (e) {}
        alert("Firestore daily free write quota is reached for today. User deletion cannot be written to cloud until quota resets at midnight PST.");
      } else {
        alert(`Failed to delete profile: ${err.message || err}`);
      }
    }
  };

  if (!isOpen) return null;

  const filteredUsers = users.filter(u => 
    u.displayName.toLowerCase().includes(searchQuery.toLowerCase()) ||
    u.email.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto flex items-center justify-center font-sans antialiased text-xs">
      {/* Overlay Backdrop */}
      <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs transition-opacity" onClick={onClose}></div>

      {/* Modal Card container */}
      <div className="relative bg-white rounded-2xl max-w-2xl w-full mx-4 shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[85vh] z-10">
        
        {/* Header */}
        <div className="px-6 py-4.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-2.5">
            <div className="h-8 w-8 bg-indigo-50 text-indigo-700 rounded-lg flex items-center justify-center border border-indigo-150">
              <Shield size={16} className="stroke-[2.5]" />
            </div>
            <div>
              <h3 className="font-black text-slate-900 text-sm tracking-tight">System User Management</h3>
              <p className="text-[10px] text-slate-500 font-bold mt-0.5">Control pipeline editing and status moving authorizations</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 hover:bg-slate-200 text-slate-400 hover:text-slate-700 rounded-lg transition-all cursor-pointer"
          >
            <X size={15} className="stroke-[2.5]" />
          </button>
        </div>

        {/* Global Administration Contact Setting */}
        <div className="bg-indigo-50/30 p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0 relative">
          <div className="flex items-start space-x-2.5">
            <div className="p-2 bg-indigo-50 text-indigo-700 rounded-lg shrink-0 mt-0.5 border border-indigo-100">
              <Mail size={13} className="stroke-[2.2]" />
            </div>
            <div>
              <span className="block font-black text-slate-800 text-[10px] uppercase tracking-wider">Administration Contact Info</span>
              <p className="text-[9px] text-slate-500 font-bold mt-0.5 max-w-sm">New users see this contact email on the login screen to request higher-level access permissions or read/write credentials.</p>
            </div>
          </div>
          <div className="flex items-center space-x-2 w-full sm:w-auto mt-2 sm:mt-0">
            <input
              type="email"
              value={adminContact}
              onChange={(e) => setAdminContact(e.target.value)}
              placeholder="admin@yourcompany.com"
              className="bg-white border border-slate-200 focus:border-indigo-500 text-slate-800 px-3 py-1.5 rounded-xl font-bold text-[10px] min-w-[180px] w-full sm:w-auto outline-hidden"
            />
            <button
              onClick={handleUpdateContact}
              disabled={isSavingContact}
              className="bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold px-3.5 py-1.5 rounded-xl text-[10px] cursor-pointer shadow-3xs shrink-0 transition-all disabled:opacity-50"
            >
              {isSavingContact ? "Saving..." : "Update"}
            </button>
          </div>
          {contactSuccessMsg && (
            <div className="absolute bottom-2 right-5 bg-emerald-600 text-white px-3 py-1 rounded-lg font-black text-[9px] tracking-wide shadow-sm z-30">
              {contactSuccessMsg}
            </div>
          )}
        </div>

        {/* Search & Filter Bar */}
        <div className="p-5 border-b border-slate-150 bg-white flex flex-col md:flex-row md:items-center justify-between gap-3.5 shrink-0">
          <div className="relative flex-1">
            <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-slate-400">
              <Search size={13} />
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search users by name or email..."
              className="w-full bg-slate-50/50 hover:bg-slate-50 border border-slate-200 focus:border-indigo-500 focus:bg-white text-slate-800 px-3.5 py-2 pl-9 rounded-xl outline-hidden font-medium transition-all"
            />
          </div>
          <div className="text-[10px] text-slate-500 font-bold shrink-0 self-end md:self-center">
            Total Enrolled Users: <span className="text-slate-800 font-black">{users.length}</span>
          </div>
        </div>

        {/* Content Area - User List */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl flex items-start space-x-2">
              <ShieldAlert size={14} className="shrink-0 text-rose-600 mt-0.5" />
              <span className="font-semibold text-[10px]">{error}</span>
            </div>
          )}

          {filteredUsers.length === 0 ? (
            <div className="py-16 text-center text-slate-400 bg-slate-50/50 border border-dashed border-slate-200 rounded-2xl flex flex-col items-center justify-center space-y-2.5">
              <User size={24} className="stroke-[1.5] text-slate-300" />
              <span className="font-bold text-[10px] uppercase tracking-wider text-slate-450">No users found matching query.</span>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-150 rounded-xl overflow-hidden bg-white">
              {filteredUsers.map((user) => {
                const isSelf = user.uid === currentUserId;
                const customReadOnly = user.isReadOnly !== undefined ? user.isReadOnly : user.role === 'viewer';
                
                return (
                  <div key={user.uid} className={`p-4 flex items-center justify-between gap-4 transition-all ${isSelf ? 'bg-indigo-50/20' : 'hover:bg-slate-50/50'}`}>
                    <div className="flex items-center space-x-3 truncate">
                      {/* Avatar badge */}
                      <div className={`h-8 w-8 rounded-full flex items-center justify-center font-black text-xs uppercase shrink-0 border shadow-3xs ${
                        user.role === 'admin' 
                          ? 'bg-rose-50 text-rose-700 border-rose-200' 
                          : user.role === 'editor' 
                            ? 'bg-indigo-50 text-indigo-700 border-indigo-200' 
                            : 'bg-slate-50 text-slate-600 border-slate-200'
                      }`}>
                        {user.displayName.slice(0, 2).toUpperCase()}
                      </div>

                      {/* Name & details (Clickable display name) */}
                      <div className="truncate">
                        <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                          <button
                            onClick={() => setSelectedPermissionsUser(user)}
                            className="font-black text-slate-900 text-xs truncate hover:text-indigo-600 hover:underline cursor-pointer focus:outline-hidden text-left"
                            title="Click to customize menu permissions & read-only settings"
                          >
                            {user.displayName}
                          </button>
                          {isSelf && (
                            <span className="bg-indigo-100 text-indigo-700 font-extrabold text-[8px] px-1.5 py-0.5 rounded-full uppercase tracking-wider border border-indigo-200 shrink-0">
                              You
                            </span>
                          )}
                          <span className={`text-[8px] font-black uppercase tracking-wider px-1.5 py-0.2 rounded-md ${
                            customReadOnly ? 'bg-slate-100 text-slate-500 border border-slate-200' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          }`}>
                            {customReadOnly ? 'Read-Only' : 'Read/Write'}
                          </span>
                        </div>
                        <div className="flex items-center space-x-1.5 mt-1 flex-wrap gap-y-1">
                          <span className="text-[10px] text-slate-450 font-semibold truncate block">{user.email}</span>
                          <span className="text-slate-300">•</span>
                          
                          {/* Last Visit Badge */}
                          {(() => {
                            const visit = formatLastVisited(user.lastVisitedAt, user.createdAt);
                            return (
                              <div 
                                className={`flex items-center space-x-1 px-1.5 py-0.5 rounded-md text-[9px] border transition-all ${
                                  visit.isOnline 
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200 shadow-3xs' 
                                    : 'bg-slate-50 text-slate-600 border-slate-200/80'
                                }`}
                                title={`Last active date/time: ${visit.fullDate}`}
                              >
                                <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${visit.isOnline ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />
                                <span className="text-slate-400 font-medium">Last visit:</span>
                                <span className={`font-bold ${visit.isOnline ? 'text-emerald-700 font-extrabold' : 'text-slate-700'}`}>{visit.text}</span>
                              </div>
                            );
                          })()}

                          <span className="text-slate-300">•</span>
                          <button
                            onClick={() => setSelectedPermissionsUser(user)}
                            className="text-[9px] text-indigo-500 hover:text-indigo-700 font-black uppercase tracking-wider flex items-center space-x-0.5"
                          >
                            <Sliders size={10} />
                            <span>Config Custom Menu Access</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Controls & Actions */}
                    <div className="flex items-center space-x-3.5 shrink-0">
                      {/* Role drop-down selector */}
                      <div className="flex flex-col items-end">
                        <label className="text-[8px] font-black uppercase tracking-wider text-slate-400 mb-1">Assigned Role</label>
                        <select
                          value={user.role}
                          onChange={(e) => handleRoleChange(user.uid, e.target.value as UserRole)}
                          disabled={isSelf}
                          className="bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-800 rounded-lg px-2 py-1 font-bold outline-hidden transition-all text-[10px] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <option value="viewer">Viewer (Read-Only Defaults)</option>
                          <option value="editor">Editor (Can Edit & Move Defaults)</option>
                          <option value="admin">Administrator (Full Access Defaults)</option>
                        </select>
                      </div>

                      {/* Delete profile completely */}
                      {!isSelf && (
                        <button
                          onClick={() => handleDeleteUser(user.uid, user.email)}
                          className="p-2 border border-slate-200 hover:border-rose-200 hover:bg-rose-50 text-slate-400 hover:text-rose-600 rounded-lg transition-all cursor-pointer mt-4"
                          title="Revoke and delete user record"
                        >
                          <Trash2 size={12} className="stroke-[2]" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-150 flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-1.5 text-[10px] text-slate-500 font-semibold">
            <UserCheck size={12} className="text-indigo-500" />
            <span>Click any user's name or the "Config" badge to customize granular menu/write privileges.</span>
          </div>
          <button
            onClick={onClose}
            className="bg-slate-900 hover:bg-slate-800 text-white font-extrabold px-4.5 py-1.5 rounded-xl cursor-pointer"
          >
            Close Panel
          </button>
        </div>

      </div>

      {/* Sub-Modal: Custom Permissions Popup */}
      {selectedPermissionsUser && (
        <div className="fixed inset-0 z-55 flex items-center justify-center font-sans antialiased text-xs">
          {/* Sub-Overlay Backdrop */}
          <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs transition-opacity" onClick={() => setSelectedPermissionsUser(null)}></div>

          {/* Sub-Modal Container */}
          <div className="relative bg-white rounded-2xl max-w-md w-full mx-4 max-h-[90vh] shadow-2xl border border-slate-200 overflow-hidden flex flex-col z-10 animate-in fade-in zoom-in-95 duration-150">
            {/* Header */}
            <div className="px-6 pt-5 pb-3 border-b border-slate-100 flex items-start justify-between shrink-0">
              <div>
                <h4 className="font-black text-slate-900 text-sm tracking-tight">Granular Permissions</h4>
                <p className="text-[10px] text-slate-500 font-bold mt-0.5">Customize menu options & access mode</p>
              </div>
              <button
                onClick={() => setSelectedPermissionsUser(null)}
                className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-400 hover:text-slate-600 transition-all cursor-pointer"
              >
                <X size={14} className="stroke-[2.5]" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto flex-1 min-h-0">

            {/* Email indicator */}
            <div className="mb-4 bg-slate-50 border border-slate-200 rounded-xl p-3 flex items-center justify-between">
              <div>
                <span className="block font-black text-slate-700 text-[8px] uppercase tracking-wider">User Account</span>
                <span className="text-[10px] font-black text-slate-800">{selectedPermissionsUser.displayName}</span>
                <span className="text-[10px] text-slate-500 font-semibold block mt-0.5">{selectedPermissionsUser.email}</span>
              </div>
              <span className={`px-2 py-0.5 text-[8px] font-black uppercase tracking-wider rounded-full border ${
                selectedPermissionsUser.role === 'admin' 
                  ? 'bg-rose-50 text-rose-700 border-rose-200' 
                  : selectedPermissionsUser.role === 'editor' 
                    ? 'bg-indigo-50 text-indigo-700 border-indigo-200' 
                    : 'bg-slate-100 text-slate-600 border-slate-200'
              }`}>
                {selectedPermissionsUser.role}
              </span>
            </div>

            {/* Section 1: Menu Access checkboxes */}
            <div className="mb-5">
              <label className="block text-[9px] font-black uppercase tracking-wider text-slate-400 mb-2.5">Authorized Menu Options</label>
              <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
                {[
                  { id: 'dashboard', name: 'Dashboard', desc: 'Real-time pipeline metrics & status widgets' },
                  { id: 'board', name: 'Kanban', desc: 'Cutting, sewing, and finished goods column stage board' },
                  { id: 'report', name: 'Lead Time', desc: 'Processing lead-time averages & delay warnings' },
                  { id: 'calendar', name: 'Workdays', desc: 'Interactive scheduling planner by days' },
                  { id: 'calendar_report', name: 'Schedule', desc: 'Weekly & monthly production outputs summary' },
                  { id: 'analysis_report', name: 'Analysis', desc: 'Historical productivity & efficiency matrices' },
                  { id: 'plan_vs_actual_qty', name: 'Sales Order', desc: 'Target volume vs actual completed output fulfillment audit' },
                  { id: 'fabric_usage', name: 'Fabric Usage', desc: 'Planned vs delivered fabric consumption, order BOM audit & monthly spend trend' },
                  { id: 'model_catalogue', name: 'Model', desc: 'Master style catalogue, target quantities & Pantone color presets' },
                  { id: 'order_trend', name: 'Order Trend', desc: 'BCG Matrix, volume velocity trends, lifecycle migration & demand forecast' },
                  { id: 'fg_eta', name: 'FG ETA', desc: 'Flight/Train-style Finished Goods arrival ETA board based on sewing lead time' },
                  { id: 'conclusion', name: 'Conclusion', desc: 'Daily AI factory condition check & concise operational report (Admin Only)', adminOnly: true }
                ].map((menu: { id: string; name: string; desc: string; adminOnly?: boolean }) => {
                  const isLockedForNonAdmin = Boolean(menu.adminOnly && selectedPermissionsUser.role !== 'admin');
                  const isChecked = !isLockedForNonAdmin && editAllowedTabs.includes(menu.id);
                  return (
                    <label 
                      key={menu.id} 
                      className={`flex items-start space-x-3 p-2.5 border rounded-xl transition-all ${
                        isLockedForNonAdmin
                          ? 'bg-slate-50 border-slate-200 opacity-55 cursor-not-allowed'
                          : isChecked 
                            ? 'bg-indigo-50/40 border-indigo-200 hover:bg-indigo-50/60 cursor-pointer' 
                            : 'border-slate-200 hover:bg-slate-50 cursor-pointer'
                      }`}
                    >
                      <input 
                        type="checkbox"
                        checked={isChecked}
                        disabled={isLockedForNonAdmin}
                        onChange={() => {
                          if (isLockedForNonAdmin) return;
                          if (isChecked) {
                            setEditAllowedTabs(editAllowedTabs.filter(t => t !== menu.id));
                          } else {
                            setEditAllowedTabs([...editAllowedTabs, menu.id]);
                          }
                        }}
                        className="mt-0.5 accent-indigo-600 cursor-pointer h-3.5 w-3.5 disabled:cursor-not-allowed"
                      />
                      <div className="flex-1">
                        <div className="flex items-center space-x-1.5">
                          <span className="block font-bold text-slate-800 text-[10px] leading-tight">{menu.name}</span>
                          {menu.adminOnly && (
                            <span className="px-1.5 py-0.2 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[8px] font-black uppercase tracking-wider">
                              Admin Only
                            </span>
                          )}
                        </div>
                        <span className="block text-[8px] text-slate-400 font-semibold mt-0.5 leading-normal">{menu.desc}</span>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Section 2: Read-Only toggle */}
            <div className="mb-6 pt-4 border-t border-slate-100">
              <div className="flex items-start justify-between bg-slate-50 p-2.5 border border-slate-200 rounded-xl">
                <div className="flex-1 pr-4">
                  <div className="flex items-center space-x-1.5">
                    {editIsReadOnly ? (
                      <Lock size={12} className="text-amber-500" />
                    ) : (
                      <Unlock size={12} className="text-emerald-500" />
                    )}
                    <label className="block font-black text-slate-800 text-[10px]">Read-Only Access Mode</label>
                  </div>
                  <p className="text-[8px] text-slate-400 font-semibold mt-1 leading-normal">
                    When active, this user cannot add, edit, move, or delete any orders, even on menus that support editing.
                  </p>
                </div>
                <div className="flex items-center mt-1">
                  <input
                    type="checkbox"
                    checked={editIsReadOnly}
                    onChange={(e) => setEditIsReadOnly(e.target.checked)}
                    className="h-4 w-4 text-indigo-600 border-slate-300 rounded-sm focus:ring-indigo-500 cursor-pointer accent-indigo-600"
                  />
                </div>
              </div>
            </div>

            </div>

            {/* Sticky Actions Footer */}
            <div className="px-6 py-4 flex items-center justify-end space-x-2 border-t border-slate-100 bg-slate-50 shrink-0">
              <button
                onClick={() => setSelectedPermissionsUser(null)}
                className="px-3.5 py-1.5 border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 font-extrabold rounded-lg transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleSavePermissions}
                className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold rounded-lg transition-all cursor-pointer shadow-3xs"
              >
                Save Permissions
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingDeleteUser && (
        <ConfirmDialog
          isOpen={true}
          title="Delete User Profile"
          message={`Are you absolutely sure you want to delete user profile for "${pendingDeleteUser.email}"?`}
          confirmLabel="Delete User"
          variant="danger"
          onConfirm={() => executeDeleteUser(pendingDeleteUser.uid, pendingDeleteUser.email)}
          onCancel={() => setPendingDeleteUser(null)}
        />
      )}
    </div>
  );
}
