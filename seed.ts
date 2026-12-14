import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import bcrypt from "bcrypt";

const dbUrl = new URL(process.env.DATABASE_URL!);
const isLocal = dbUrl.hostname === "localhost" || dbUrl.hostname === "127.0.0.1";

const adapter = new PrismaMariaDb({
  host: dbUrl.hostname,
  port: Number(dbUrl.port) || 3306,
  user: decodeURIComponent(dbUrl.username),
  password: decodeURIComponent(dbUrl.password),
  database: dbUrl.pathname.replace(/^\//, ""),
  ssl: isLocal ? undefined : { rejectUnauthorized: true },
});

const prisma = new PrismaClient({ adapter });

const USERS_TO_SEED = [
  {
    email: "staff@jewelcafe.com",
    name: "Jewel Cafe Staff",
    password: "password123",
  },
  {
    email: "mason@crane-a.co.jp",
    name: "Mason Choo",
    password: "CraneCentral_135",
  },
];

async function main() {
  for (const account of USERS_TO_SEED) {
    const hashedPassword = await bcrypt.hash(account.password, 10);

    const user = await prisma.user.upsert({
      where: { email: account.email },
      update: {
        name: account.name,
      },
      create: {
        email: account.email,
        name: account.name,
        password: hashedPassword,
      },
    });

    console.log("Seeded user:", user.email);
  }
}

main()
  .catch((e) => {
    console.error("Seed failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });