"use server";
import { redirect } from "next/navigation";
import { getAuth } from "@/lib/auth/server";
import { clampStr } from "@/lib/util";

export interface SignUpState {
  error: string;
  name: string;
  email: string;
}

export async function signUp(_prev: SignUpState | null, form: FormData): Promise<SignUpState> {
  const name = clampStr(form.get("name"), 40);
  const email = clampStr(form.get("email"), 254);
  const password = form.get("password");
  if (!name || !email || typeof password !== "string" || !password) {
    return { error: "Fill in your name, email and password.", name, email };
  }
  const { error } = await getAuth().signUp.email({ name, email, password });
  if (error) return { error: error.message || "Couldn't create the account. Try again.", name, email };
  redirect("/account");
}
