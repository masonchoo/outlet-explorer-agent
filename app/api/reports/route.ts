import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { Prisma } from "@prisma/client";
import { authOptions } from "@/app/lib/auth";
import { prisma } from "@/app/lib/prisma";

export const dynamic = "force-dynamic";

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

async function currentUser() {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim();

  if (!email) return null;

  return prisma.user.findUnique({ where: { email } });
}

export async function GET() {
  const user = await currentUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const reports = await prisma.savedReport.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      id: true,
      areaName: true,
      lat: true,
      lng: true,
      footfall: true,
      rent: true,
      competitors: true,
      summary: true,
      createdAt: true,
    },
  });

  return NextResponse.json({ reports });
}

export async function POST(req: Request) {
  const user = await currentUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  let body: unknown;

  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid report payload." },
      { status: 400 },
    );
  }

  if (!isObject(body)) {
    return NextResponse.json(
      { error: "Invalid report payload." },
      { status: 400 },
    );
  }

  const areaName = asString(body.areaName);
  const analysis = asString(body.analysis);
  const lat = Number(body.lat);
  const lng = Number(body.lng);
  const footfall = asString(body.footfall) || null;
  const rent = asString(body.rent) || null;
  const competitors = asString(body.competitors) || null;
  const summary = isObject(body.summary) ? body.summary : null;
  const growthAreas = Array.isArray(body.growthAreas)
    ? body.growthAreas
    : null;

  if (
    !areaName ||
    !analysis ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    Math.abs(lat) > 90 ||
    Math.abs(lng) > 180
  ) {
    return NextResponse.json(
      { error: "A location and a generated report are required." },
      { status: 400 },
    );
  }

  if (analysis.length > 200_000) {
    return NextResponse.json(
      { error: "The report is too large to save." },
      { status: 413 },
    );
  }

  const report = await prisma.savedReport.create({
    data: {
      user: { connect: { id: user.id } },
      areaName,
      lat,
      lng,
      footfall,
      rent,
      competitors,
      analysis,
      ...(summary
        ? { summary: summary as Prisma.InputJsonValue }
        : {}),
      ...(growthAreas
        ? { growthAreas: growthAreas as Prisma.InputJsonValue }
        : {}),
    },
    select: {
      id: true,
      createdAt: true,
    },
  });

  return NextResponse.json({ report }, { status: 201 });
}
