import NextAuth from "next-auth";
import type { DefaultSession } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import { prisma } from "./lib/prisma";
import { verifyPassword } from "./lib/auth/password";
import { getAuthSecret } from "./lib/auth/secret";
import { getClientIp, rateLimit } from "./lib/rate-limit";
import { createAuthSession } from "./lib/auth/sessions";
import { findOrCreateGoogleUser } from "./lib/auth/google-user";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
    } & DefaultSession["user"];
    /** Server-side session id (auth_sessions), checked on every request. */
    sid?: string;
  }
}

export const { handlers, signIn, signOut, auth } = NextAuth({
  secret: getAuthSecret(),
  trustHost: true,
  session: {
    strategy: "jwt",
    maxAge: 30 * 24 * 60 * 60, // 30 days
  },
  pages: {
    signIn: "/",
    error: "/",
  },
  providers: [
    Google({
      clientId:
        process.env.GOOGLE_CLIENT_ID ||
        process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ||
        "",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET || "",
    }),
    Credentials({
      name: "credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, request) {
        if (
          typeof credentials?.email !== "string" ||
          typeof credentials?.password !== "string" ||
          credentials.email.length > 254 ||
          credentials.password.length > 128
        ) {
          return null;
        }

        const normalizedEmail = credentials.email.trim().toLowerCase();

        // Throttle password guessing per IP and per account
        const ip = request ? getClientIp(request.headers) : "unknown";
        const byIp = await rateLimit(`login:ip:${ip}`, 20, 15 * 60 * 1000);
        const byEmail = await rateLimit(`login:email:${normalizedEmail}`, 10, 15 * 60 * 1000);
        if (!byIp.ok || !byEmail.ok) {
          return null;
        }
        const user = await prisma.user.findUnique({
          where: { email: normalizedEmail },
        });

        if (!user || !user.passwordHash) {
          return null;
        }

        const isValid = verifyPassword(
          credentials.password as string,
          user.passwordHash
        );

        if (!isValid) {
          return null;
        }

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          image: user.avatarUrl,
        };
      },
    }),
  ],
  callbacks: {
    async signIn({ user, account, profile }) {
      if (account?.provider === "google") {
        const email = user.email?.trim().toLowerCase();
        if (!email) return false;
        // Accounts are matched by email, so the address must be verified by Google
        if (profile?.email_verified !== true) return false;

        const dbUser = await findOrCreateGoogleUser({
          email,
          name: user.name,
          avatarUrl: user.image,
        });

        user.id = dbUser.id;
      }
      return true;
    },
    async jwt({ token, user }) {
      // `user` is only present at sign-in: start a revocable server session
      if (user?.id) {
        token.id = user.id;
        token.sid = await createAuthSession(user.id);
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && token?.id) {
        session.user.id = token.id as string;
      }
      if (typeof token?.sid === "string") {
        session.sid = token.sid;
      }
      return session;
    },
  },
});
