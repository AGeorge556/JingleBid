import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { Logo } from "@/components/ui";
import { getAuth } from "@/lib/auth/server";
import { SignUpForm } from "./form";

async function Account() {
  await connection(); // render per request, never at build time
  const { data: session, error } = await getAuth().getSession();
  if (error) {
    console.error(error);
    return <p role="alert" className="card p-5">Couldn&apos;t load your account. Try again in a moment.</p>;
  }
  if (!session?.user) return <SignUpForm />;
  return (
    <div className="card p-5">
      <h1 className="font-display text-xl font-semibold">You&apos;re signed in</h1>
      <p className="mt-2 font-bold">{session.user.name}</p>
      <p className="muted">{session.user.email}</p>
    </div>
  );
}

export default function AccountPage() {
  return (
    <main className="flex-1 w-full max-w-md mx-auto px-5 py-8 sm:py-14 space-y-8">
      <Link href="/" className="block"><Logo /></Link>
      <Suspense fallback={<p className="muted">Loading…</p>}>
        <Account />
      </Suspense>
    </main>
  );
}
