"use client";
import { getApps, initializeApp } from "firebase/app";
import {
  initializeAuth,
  inMemoryPersistence,
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type Auth,
} from "firebase/auth";
import { firebaseOptions } from "@/lib/config/public";
let auth: Auth | undefined;
function client() {
  const app =
    getApps().find((a) => a.name === "repodeck-web") ??
    initializeApp(firebaseOptions(), "repodeck-web");
  return (auth ??= initializeAuth(app, {
    persistence: inMemoryPersistence,
    popupRedirectResolver: browserPopupRedirectResolver,
  }));
}
function session(method: "POST" | "DELETE", idToken?: string) {
  return fetch("/api/v1/auth/session", {
    method,
    credentials: "same-origin",
    redirect: "error",
    headers: {
      "content-type": "application/json",
      "x-repodeck-request": "session",
    },
    body: idToken ? JSON.stringify({ idToken }) : undefined,
  });
}
export async function googleLogin() {
  const instance = client();
  const result = await signInWithPopup(instance, new GoogleAuthProvider());
  try {
    const r = await session("POST", await result.user.getIdToken());
    if (r.status === 503) throw Error("unavailable");
    if (!r.ok) throw Error(r.status === 429 ? "busy" : "exchange");
  } finally {
    await signOut(instance);
  }
}
export async function logout() {
  const r = await session("DELETE");
  if (!r.ok) throw Error("logout");
  if (auth) await signOut(auth);
}
