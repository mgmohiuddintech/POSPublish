import { createFileRoute, redirect } from "@tanstack/react-router";

// Entry point: the sign-in screen decides where a signed-in user continues.
export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "BeanzPOS · Sign in to your workspace" },
      { name: "description", content: "Access your BeanzPOS company, branch and point of sale." },
      { property: "og:title", content: "BeanzPOS · Sign in to your workspace" },
      { property: "og:description", content: "Access your BeanzPOS company, branch and point of sale." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  beforeLoad: () => {
    throw redirect({ to: "/login" });
  },
});
