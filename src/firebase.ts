import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  type User,
} from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

// Always bind explicitly to the provisioned Firestore database ID
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const PRIMARY_TEACHER_EMAIL = 'mungunchimeg1qm8@moes.edu.mn';
export const TEACHER_REDIRECT_FLAG = 'khurd_2a_reopen_teacher';

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account',
  login_hint: PRIMARY_TEACHER_EMAIL,
});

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

export function isEmbeddedFrame(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export async function signInTeacherWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  try {
    await result.user.getIdToken(true);
  } catch {
    // Non-fatal: Firebase SDK still holds the valid sign-in token
  }
  return result.user;
}

export async function signInTeacherWithRedirect(): Promise<void> {
  try {
    sessionStorage.setItem(TEACHER_REDIRECT_FLAG, '1');
  } catch {
    // Ignore restricted sessionStorage environments
  }
  await signInWithRedirect(auth, googleProvider);
}

export async function completeTeacherRedirectSignIn(): Promise<{
  user: User | null;
  error: unknown | null;
}> {
  try {
    const result = await getRedirectResult(auth);
    if (result?.user) {
      try {
        await result.user.getIdToken(true);
      } catch {
        // Non-fatal
      }
      return { user: result.user, error: null };
    }
    return { user: null, error: null };
  } catch (error) {
    return { user: null, error };
  }
}

export function formatGoogleAuthError(err: unknown): {
  message: string;
  autoRedirect: boolean;
  showRedirectOption: boolean;
} {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  const inFrame = isEmbeddedFrame();
  const host = typeof window !== 'undefined' ? window.location.hostname : '';

  if (code === 'auth/cancelled-popup-request') {
    return {
      message: 'Нэвтрэх цонх аль хэдийн нээгдсэн байна. Нэг удаа дараад түр хүлээнэ үү.',
      autoRedirect: false,
      showRedirectOption: !inFrame,
    };
  }
  if (code === 'auth/popup-closed-by-user') {
    return {
      message: inFrame
        ? 'Google нэвтрэх цонх хаагдлаа. Дахин дарж оролдох эсвэл вебийг шинэ таб (Chrome/Safari) дээр нээгээд нэвтэрнэ үү.'
        : 'Google нэвтрэх цонх хаагдлаа. Хэрэв цонх өөрөө хаагдаад байвал доорх «Хуудас шилжиж нэвтрэх» товчийг ашиглана уу.',
      autoRedirect: false,
      showRedirectOption: !inFrame,
    };
  }
  if (
    code === 'auth/popup-blocked' ||
    code === 'auth/operation-not-supported-in-this-environment'
  ) {
    return {
      message: inFrame
        ? `Хөтөч нэвтрэх цонхыг (pop-up) хаасан байна (${code}). Хөтчийн хаягийн мөрнөөс pop-up зөвшөөрөх эсвэл энэ вебийг Chrome/Safari-д шинэ табаар нээгээд орно уу.`
        : `Хөтөч нэвтрэх цонхыг (pop-up) хаасан байна (${code}). Хөтчийн тохиргооноос pop-up зөвшөөрөөд дахин дарах эсвэл доорх «Хуудас шилжиж нэвтрэх» товчоор оролдоно уу.`,
      autoRedirect: false,
      showRedirectOption: !inFrame,
    };
  }
  if (code === 'auth/unauthorized-domain') {
    return {
      message: `Энэ хаяг (${host}) Google нэвтрэлтэд зөвшөөрөгдөөгүй байна (${code}). Албан ёсны линкийг ашиглан орно уу.`,
      autoRedirect: false,
      showRedirectOption: false,
    };
  }
  if (code === 'auth/network-request-failed') {
    return {
      message: `Интернет холболт тасарсан байна (${code}). Сүлжээгээ шалгаад дахин оролдоно уу.`,
      autoRedirect: false,
      showRedirectOption: !inFrame,
    };
  }
  if (code === 'auth/internal-error') {
    return {
      message: inFrame
        ? `Google нэвтрэх цонх нээхэд хөтчийн хязгаарлалт гарлаа (${code}). Энэ линкийг Chrome/Safari дээр тусад нь шинэ табаар нээгээд орно уу.`
        : `Google нэвтрэхэд түр алдаа гарлаа (${code}). Доорх «Хуудас шилжиж нэвтрэх» товчоор оролдоно уу.`,
      autoRedirect: false,
      showRedirectOption: !inFrame,
    };
  }

  const suffix = code ? ` (${code})` : '';
  return {
    message: `Google нэвтрэлт амжилтгүй боллоо${suffix}. Дахин оролдох эсвэл вебийг Chrome/Safari дээр нээгээд нэвтэрнэ үү.`,
    autoRedirect: false,
    showRedirectOption: !inFrame,
  };
}

export async function signOutTeacherFromGoogle(): Promise<void> {
  await signOut(auth);
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'classroom_config', 'main'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  void testConnection();
}
