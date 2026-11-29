import { NextResponse } from "next/server";
import { createRlsServerClient } from "@/server/supabase/server";

export async function POST(): Promise<NextResponse> {
  const supabase = await createRlsServerClient();
  if (supabase) {
    await supabase.auth.signOut();
  }
  return NextResponse.json({ status: "signed_out" }, { status: 200 });
}
