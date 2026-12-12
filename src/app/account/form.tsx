"use client";
import { useActionState } from "react";
import { Field } from "@/components/ui";
import { signUp } from "./actions";

export function SignUpForm() {
  const [state, action, pending] = useActionState(signUp, null);
  return (
    <form action={action} className="card p-5 space-y-3">
      <h1 className="font-display text-xl font-semibold">Create an account</h1>
      <Field label="Your name">
        <input className="input" name="name" defaultValue={state?.name} autoComplete="name" maxLength={40} required />
      </Field>
      <Field label="Email">
        <input className="input" name="email" type="email" defaultValue={state?.email} autoComplete="email" maxLength={254} required />
      </Field>
      <Field label="Password" hint="At least 8 characters.">
        <input className="input" name="password" type="password" autoComplete="new-password" minLength={8} required />
      </Field>
      {state?.error ? <p role="alert" className="font-semibold text-gold-300">{state.error}</p> : null}
      <button className="btn btn-primary w-full" disabled={pending}>{pending ? "Creating…" : "Sign up"}</button>
    </form>
  );
}
