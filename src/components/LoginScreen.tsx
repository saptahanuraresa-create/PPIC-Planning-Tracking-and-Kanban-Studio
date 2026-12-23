import React, { useState, useEffect } from 'react';
import { auth, db } from '../firebase';
import { 
  signInWithPopup, 
  GoogleAuthProvider 
} from 'firebase/auth';
import { doc, setDoc, getDoc } from 'firebase/firestore';
import { AlertCircle, Loader2, ShieldCheck, TrainFront, ArrowRight } from 'lucide-react';
import { UserProfile } from '../types';
import { logFirebaseWriteStart, logFirebaseWriteSuccess, logFirebaseWriteError } from '../utils/firestoreLogger';
import { APP_LOGO } from '../constants/logo';

interface LoginScreenProps {
  onOpenPublicFGETA?: () => void;
}

export default function LoginScreen({ onOpenPublicFGETA }: LoginScreenProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adminContact, setAdminContact] = useState<string>('purchasing.fsa@gmail.com');

  useEffect(() => {
    let cancelled = false;
    getDoc(doc(db, 'settings', 'system'))
      .then((snapshot) => {
        if (!cancelled && snapshot.exists()) {
          const data = snapshot.data();
          if (data && data.adminContact) {
            setAdminContact(data.adminContact);
          }
        }
      })
      .catch((err) => {
        console.warn("Could not load system settings:", err);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleGoogleAuth = async () => {
    setError(null);
    setLoading(true);
    const provider = new GoogleAuthProvider();
    try {
      const userCredential = await signInWithPopup(auth, provider);
      const user = userCredential.user;

      // Check if profile exists, otherwise create it
      try {
        const userDocRef = doc(db, 'users', user.uid);
        const userDoc = await getDoc(userDocRef);
        const todayDate = new Date().toISOString().split('T')[0];
        const nowIso = new Date().toISOString();
        if (!userDoc.exists()) {
          const isBootstrappedAdmin = user.email?.toLowerCase() === 'purchasing.fsa@gmail.com';
          const userProfile: UserProfile = {
            uid: user.uid,
            email: user.email || '',
            displayName: user.displayName || user.email?.split('@')[0] || 'User',
            role: isBootstrappedAdmin ? 'admin' : 'viewer',
            createdAt: nowIso,
            lastVisitedAt: todayDate,
            allowedTabs: isBootstrappedAdmin 
              ? ['dashboard', 'board', 'report', 'calendar', 'calendar_report', 'analysis_report', 'plan_vs_actual_qty', 'model_catalogue', 'order_trend', 'fg_eta', 'conclusion'] 
              : ['dashboard', 'report', 'calendar_report', 'analysis_report', 'plan_vs_actual_qty', 'model_catalogue', 'order_trend', 'fg_eta'],
            isReadOnly: !isBootstrappedAdmin
          };
          const writeId = logFirebaseWriteStart({
            path: `users/${user.uid}`,
            type: 'setDoc',
            caller: 'LoginScreen (initial user profile)',
            summary: `Bootstrap user profile for ${userProfile.email} (${userProfile.role})`,
            payload: userProfile
          });
          await setDoc(userDocRef, userProfile);
          logFirebaseWriteSuccess(writeId);
        } else {
          const profileData = userDoc.data();
          const existingVisitDate = profileData?.lastVisitedAt ? profileData.lastVisitedAt.split('T')[0] : '';
          // Only write if this user has not yet recorded a visit for today
          if (existingVisitDate !== todayDate) {
            const touchWriteId = logFirebaseWriteStart({
              path: `users/${user.uid}`,
              type: 'setDoc',
              caller: 'LoginScreen (touch visit date)',
              summary: `Update visit date for ${user.email} to ${todayDate}`,
              payload: { lastVisitedAt: todayDate }
            });
            await setDoc(userDocRef, { lastVisitedAt: todayDate }, { merge: true });
            logFirebaseWriteSuccess(touchWriteId);
          }
        }
      } catch (profileErr: any) {
        console.warn("Could not synchronize profile to Firestore (likely quota limit reached), proceeding with local session:", profileErr);
        if (profileErr?.code === 'resource-exhausted' || (profileErr?.message && (profileErr.message.includes('Quota') || profileErr.message.includes('quota')))) {
          try {
            localStorage.setItem('farrasi_quota_exceeded', 'true');
          } catch (e) {}
        }
      }
    } catch (err: any) {
      console.error("Google login error:", err);
      if (err.code === 'auth/operation-not-allowed') {
        setError('Google sign-in is not enabled in your Firebase Console. Please go to your Firebase Console -> Authentication -> Sign-in method, click "Add new provider" and enable "Google".');
      } else if (err.code !== 'auth/popup-closed-by-user') {
        setError(err.message || 'An error occurred signing in with Google.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-12 sm:px-6 lg:px-8 font-sans selection:bg-indigo-100 antialiased text-xs">
      <div className="sm:mx-auto sm:w-full sm:max-w-md flex flex-col items-center">
        {/* Logo Icon representation */}
        <div className="h-16 w-16 bg-white rounded-2xl flex items-center justify-center border border-slate-150 shadow-md">
          <img 
            src={APP_LOGO} 
            alt="Indogarment Sugih Artha Logo" 
            className="h-14 w-14 object-contain"
          />
        </div>
        
        <h2 className="mt-6 text-center text-xl font-black tracking-tight text-slate-900">
          ISA Schedule Monitoring
        </h2>
        <p className="mt-2 text-center text-[11px] text-slate-500 font-bold max-w-xs">
          Cutting, Sewing, and Finished Goods Pipeline Monitor
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white py-10 px-6 shadow-md rounded-2xl border border-slate-200 sm:px-10 flex flex-col items-center">
          
          <div className="w-full text-center mb-8">
            <h3 className="text-slate-800 font-black text-xs uppercase tracking-wider">Secure Access Only</h3>
            <p className="text-slate-500 font-medium text-[10px] mt-1.5 max-w-xs mx-auto">
              Welcome to the production workspace. Please sign in with your corporate Google account to access authorized scheduling and tracking tools.
            </p>
          </div>

          {error && (
            <div className="w-full mb-6 bg-rose-50 border border-rose-200 text-rose-800 px-3.5 py-2.5 rounded-xl flex items-start space-x-2 animate-in fade-in slide-in-from-top-1">
              <AlertCircle size={14} className="shrink-0 text-rose-600 mt-0.5" />
              <span className="font-semibold text-[10px]">{error}</span>
            </div>
          )}

          <div className="w-full">
            <button
              onClick={handleGoogleAuth}
              disabled={loading}
              className="w-full flex items-center justify-center space-x-3 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white border border-indigo-600 py-3.5 px-4 rounded-xl shadow-md hover:shadow-lg font-black text-[11px] uppercase tracking-wider cursor-pointer disabled:opacity-60 transition-all ring-4 ring-indigo-100"
            >
              {loading ? (
                <Loader2 size={16} className="animate-spin text-white" />
              ) : (
                <>
                  <div className="bg-white p-1 rounded-lg flex items-center justify-center">
                    <svg className="h-4.5 w-4.5" viewBox="0 0 24 24">
                      <path
                        fill="#EA4335"
                        d="M12.24 10.285V14.4h6.887c-.275 1.565-1.88 4.604-6.887 4.604-4.33 0-7.86-3.577-7.86-8s3.53-8 7.86-8c2.46 0 4.105 1.025 5.047 1.926l3.245-3.125C18.425 2.07 15.615 1 12.24 1 6.51 1 1.86 5.65 1.86 11.38s4.65 10.38 10.38 10.38c5.98 0 9.96-4.205 9.96-10.13 0-.68-.074-1.2-.165-1.72H12.24z"
                      />
                    </svg>
                  </div>
                  <span>Sign In with Google</span>
                </>
              )}
            </button>

            {onOpenPublicFGETA && (
              <>
                <div className="my-5 flex items-center gap-3">
                  <div className="h-px flex-1 bg-slate-200" />
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Or Quick View
                  </span>
                  <div className="h-px flex-1 bg-slate-200" />
                </div>

                <button
                  type="button"
                  onClick={onOpenPublicFGETA}
                  className="w-full flex items-center justify-between bg-slate-50 hover:bg-emerald-50/70 text-slate-800 hover:text-emerald-900 border border-slate-200 hover:border-emerald-300 py-3 px-4 rounded-xl shadow-2xs transition-all cursor-pointer group"
                >
                  <div className="flex items-center space-x-3 text-left">
                    <div className="h-8 w-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 border border-emerald-200/80">
                      <TrainFront size={16} className="stroke-[2.3]" />
                    </div>
                    <div>
                      <div className="font-black text-[11px] uppercase tracking-wider">
                        Open Live FG ETA Board
                      </div>
                      <div className="text-[10px] text-slate-500 font-medium">
                        No login required • Read-only arrival schedule
                      </div>
                    </div>
                  </div>
                  <ArrowRight size={15} className="text-slate-400 group-hover:text-emerald-700 group-hover:translate-x-0.5 transition-all shrink-0" />
                </button>
              </>
            )}
          </div>

          <div className="mt-8 w-full border-t border-slate-150 pt-6 text-center">
            <div className="flex items-center justify-center space-x-1.5 text-slate-450 font-bold text-[9px] uppercase tracking-wider">
              <ShieldCheck size={11} className="text-emerald-500 stroke-[2.5]" />
              <span>Authorized Personnel Directory</span>
            </div>
            
            <p className="text-[10px] text-slate-450 font-semibold mt-3.5">
              System Administration Contact:
            </p>
            <code className="text-[10px] font-mono font-black text-indigo-600 bg-indigo-50/50 px-2.5 py-1.5 rounded-lg border border-indigo-150 inline-block mt-1.5 select-all">
              {adminContact}
            </code>
          </div>

        </div>
      </div>
    </div>
  );
}
