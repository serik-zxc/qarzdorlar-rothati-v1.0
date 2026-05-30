/**
 * firebase.js — NasiyaPro Firebase Module
 * Bu fayl Firebase ni yuklaydi va fbSave/fbLoad ni global qiladi
 */

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getFirestore, doc, setDoc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyAIpdIocqYwBcsOt8XDsbptbNBadA071uw",
  authDomain: "qarzdorlar-sayti.firebaseapp.com",
  projectId: "qarzdorlar-sayti",
  storageBucket: "qarzdorlar-sayti.firebasestorage.app",
  messagingSenderId: "1036236500604",
  appId: "1:1036236500604:web:41a8416dfee0e3a3c123f9"
};

try {
  const _fbApp = initializeApp(firebaseConfig);
  const _db = getFirestore(_fbApp);

  window._fbSave = async function(key, data) {
    try {
      await setDoc(doc(_db, 'nasiyapro', key), { data: JSON.stringify(data) });
    } catch(e) {
      console.warn('Firebase save error:', e);
    }
  };

  window._fbLoad = async function(key) {
    try {
      const snap = await getDoc(doc(_db, 'nasiyapro', key));
      if (snap.exists()) return JSON.parse(snap.data().data);
    } catch(e) {
      console.warn('Firebase load error:', e);
    }
    return null;
  };

  console.log('✅ Firebase ulandi!');
} catch(e) {
  console.warn('Firebase init xatosi:', e);
  window._fbSave = async () => {};
  window._fbLoad = async () => null;
}
