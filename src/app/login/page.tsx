import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AuthForm } from "@/components/auth/auth-form";
import { getRuntimeEnv } from "@/server/config/env";

export const metadata: Metadata = {
  title: "Sign In",
};

export default function LoginPage() {
  const env = getRuntimeEnv();

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col justify-between px-4 py-6 sm:px-6">
      <div>
        <Link
          href="/"
          className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-medium text-slate-400 transition hover:bg-slate-900 hover:text-slate-200"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to Dashboard</span>
        </Link>
      </div>

      <main className="my-8 flex flex-1 items-center justify-center">
        <AuthForm registrationMode={env.REGISTRATION_MODE} />
      </main>

      <footer className="text-center text-xs text-slate-500">
        Zero third-party telemetry · End-to-end tenant Row-Level Security
      </footer>
    </div>
  );
}
