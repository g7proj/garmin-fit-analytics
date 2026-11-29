import { NextResponse } from "next/server";

export async function GET(): Promise<NextResponse> {
  return NextResponse.json(
    {
      status: "ok",
      service: "garmin-fit-analytics",
      version: "0.1.0",
    },
    { status: 200 },
  );
}
