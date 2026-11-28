import NextAuth from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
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

const handler = NextAuth({
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email", placeholder: "staff@jewelcafe.com" },
        password: { label: "Password", type: "password" }
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) return null;

        try {
          const email = credentials.email.trim();
          const user = await prisma.user.findUnique({
            where: { email },
          });

          console.log("Auth check:", {
            email,
            foundUser: !!user,
            hasPassword: !!user?.password,
          });

          if (!user || !user.password) return null;

          const isPasswordValid = await bcrypt.compare(
            credentials.password,
            user.password
          );
          console.log("Password match:", isPasswordValid);

          if (!isPasswordValid) return null;

          return {
            id: user.id.toString(),
            email: user.email,
            name: user.name,
          };
        } catch (err) {
          console.error("Authorize error:", err);
          return null;
        }
      }
    })
  ],
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },
  secret: process.env.NEXTAUTH_SECRET,
});

export { handler as GET, handler as POST };
