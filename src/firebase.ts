import { initializeApp } from 'firebase/app';
import { getAuth, onAuthStateChanged, signInAnonymously, type User } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
const firebaseConfig = {
  apiKey: 'AIzaSyDqu4mmXJGMHNLpjFgiaKfeBezs8bNpPCU',
  authDomain: 'xclauscom.firebaseapp.com',
  projectId: 'xclauscom',
  storageBucket: 'xclauscom.firebasestorage.app',
  messagingSenderId: '764336015079',
  appId: '1:764336015079:web:690cfb09d83364f206c442',
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);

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
  path: string | null,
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

let anonAuthPromise: Promise<User> | null = null;

export function ensureAnonymousAuth(): Promise<User> {
  if (auth.currentUser) return Promise.resolve(auth.currentUser);
  if (anonAuthPromise) return anonAuthPromise;

  anonAuthPromise = new Promise<User>((resolve, reject) => {
    const unsubscribe = onAuthStateChanged(
      auth,
      (existingUser) => {
        unsubscribe();
        if (existingUser) {
          resolve(existingUser);
          return;
        }
        signInAnonymously(auth)
          .then((cred) => resolve(cred.user))
          .catch((err) => {
            anonAuthPromise = null;
            reject(err);
          });
      },
      (err) => {
        unsubscribe();
        anonAuthPromise = null;
        reject(err);
      },
    );
  });

  return anonAuthPromise;
}

export async function testConnection(): Promise<boolean> {
  try {
    await ensureAnonymousAuth();
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
    return false;
  }
}
