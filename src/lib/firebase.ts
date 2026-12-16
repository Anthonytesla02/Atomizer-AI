import { Capacitor } from '@capacitor/core';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  setPersistence,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

void setPersistence(auth, browserLocalPersistence).catch(() => {});

const LAST_ACTIVE_KEY_PREFIX = 'atomize_last_active_v1_';

export function readUserLastActive(uid: string): number | null {
  try {
    const raw = localStorage.getItem(`${LAST_ACTIVE_KEY_PREFIX}${uid}`);
    if (!raw) return null;
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? num : null;
  } catch {
    return null;
  }
}

export function recordUserActivity(uid: string, nowMs: number = Date.now()): void {
  try {
    localStorage.setItem(`${LAST_ACTIVE_KEY_PREFIX}${uid}`, String(nowMs));
  } catch {
    // ignore storage errors
  }
}

export function clearUserActivity(uid: string): void {
  try {
    localStorage.removeItem(`${LAST_ACTIVE_KEY_PREFIX}${uid}`);
  } catch {
    // ignore storage errors
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export async function signInWithGoogle() {
  await setPersistence(auth, browserLocalPersistence).catch(() => {});
  if (Capacitor.isNativePlatform()) {
    const result = await FirebaseAuthentication.signInWithGoogle();
    const idToken = result.credential?.idToken;
    if (!idToken) {
      throw new Error('Google Sign-In did not return an ID token.');
    }
    const credential = GoogleAuthProvider.credential(idToken);
    const userCredential = await signInWithCredential(auth, credential);
    recordUserActivity(userCredential.user.uid);
    return userCredential;
  }
  const userCredential = await signInWithPopup(auth, googleProvider);
  recordUserActivity(userCredential.user.uid);
  return userCredential;
}

export async function signUpWithEmail(name: string, email: string, password: string) {
  await setPersistence(auth, browserLocalPersistence).catch(() => {});
  const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
  const cleanName = name.trim();
  if (cleanName) {
    await updateProfile(credential.user, { displayName: cleanName });
  }
  recordUserActivity(credential.user.uid);
  return credential;
}

export async function signInWithEmail(email: string, password: string) {
  await setPersistence(auth, browserLocalPersistence).catch(() => {});
  const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
  recordUserActivity(credential.user.uid);
  return credential;
}

export async function signOutAccount(uid?: string) {
  const targetUid = uid || auth.currentUser?.uid;
  if (targetUid) {
    clearUserActivity(targetUid);
  }
  if (Capacitor.isNativePlatform()) {
    await FirebaseAuthentication.signOut().catch(() => {});
  }
  return signOut(auth);
}

export function formatAuthError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (
    raw.includes('SIGN_IN_CANCELED') ||
    raw.includes('auth/popup-closed-by-user') ||
    raw.includes('auth/cancelled-popup-request')
  ) {
    return '';
  }
  if (raw.includes('CREDENTIAL_NOT_AVAILABLE') || raw.includes('NoCredentialException')) {
    return 'No Google account credential was returned on this device. Make sure a Google account is signed in on your phone and that this APK SHA-1 & google-services.json are registered in Firebase.';
  }
  if (raw.includes('default_web_client_id') || raw.includes('NotFoundException')) {
    return 'Android Google Sign-In is missing google-services.json in the APK build. Add google-services.json to your repository or Codemagic secrets and rebuild.';
  }
  if (raw.includes('Account reauth failed') || raw.includes('[16]')) {
    return 'Google Sign-In rejected the app signature (SHA-1 mismatch). Add your APK signing SHA-1 to Firebase Console -> Project settings -> Your Android app and rebuild with updated google-services.json.';
  }
  if (raw.includes('auth/operation-not-allowed')) {
    return 'This sign-in method is not enabled yet in Firebase Console -> Authentication -> Sign-in method.';
  }
  if (raw.includes('auth/email-already-in-use')) {
    return 'An account with this email already exists. Switch to Sign In instead.';
  }
  if (raw.includes('auth/invalid-email')) {
    return 'Please enter a valid email address.';
  }
  if (raw.includes('auth/weak-password')) {
    return 'Please choose a password with at least 6 characters.';
  }
  if (
    raw.includes('auth/invalid-credential') ||
    raw.includes('auth/wrong-password') ||
    raw.includes('auth/user-not-found')
  ) {
    return 'Incorrect email or password. Please check and try again.';
  }
  if (raw.includes('auth/unauthorized-domain')) {
    return 'This domain is not authorized for web popup sign-in. Add it in Firebase Console -> Authentication -> Settings -> Authorized domains.';
  }
  return raw;
}
