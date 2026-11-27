import { withAuth } from "next-auth/middleware";

export default withAuth({
  pages: {
    signIn: "/login",
  },
});

export const config = {
  // This array tells the middleware to lock these specific pages
  matcher: ["/dashboard/:path*", "/api/generate-report"],
};