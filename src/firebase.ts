import { initializeApp } from 'firebase/app';
import { initializeFirestore, memoryLocalCache, doc, getDocFromServer } from 'firebase/firestore';
import { getAuth } from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';

// Purge any stale persistent IndexedDB databases that might hold zombie mutation queues from previous sessions
if (typeof window !== 'undefined' && window.indexedDB && window.indexedDB.databases) {
  window.indexedDB.databases().then(dbs => {
    dbs.forEach(dbInfo => {
      if (dbInfo.name && (dbInfo.name.startsWith('firestore/') || dbInfo.name.includes(firebaseConfig.firestoreDatabaseId))) {
        try {
          window.indexedDB.deleteDatabase(dbInfo.name);
          console.log('[Firestore] Purged zombie mutation queue in IndexedDB:', dbInfo.name);
        } catch (e) {}
      }
    });
  }).catch(() => {});
}

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// Initialize Firestore with pure in-memory cache to prevent poisoned offline mutation queues
export const db = initializeFirestore(app, {
  localCache: memoryLocalCache()
}, firebaseConfig.firestoreDatabaseId);

// Initialize Auth
export const auth = getAuth(app);

// Test connection on boot to validate Firestore server connectivity
export async function testFirestoreConnection(): Promise<{ success: boolean; message: string; databaseId: string }> {
  try {
    await getDocFromServer(doc(db, 'settings', 'admin_contact'));
    return {
      success: true,
      message: 'Connected to Firebase Firestore successfully',
      databaseId: firebaseConfig.firestoreDatabaseId
    };
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    return {
      success: false,
      message: errorMsg,
      databaseId: firebaseConfig.firestoreDatabaseId
    };
  }
}

// Auto-run connection test when running in browser
if (typeof window !== 'undefined') {
  testFirestoreConnection().then(res => {
    if (res.success) {
      console.log(`[Firebase] Connection verified for database: ${res.databaseId}`);
    } else {
      console.warn(`[Firebase] Connection check warning: ${res.message}`);
    }
  });
}
