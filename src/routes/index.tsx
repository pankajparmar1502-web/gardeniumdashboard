import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard" });
  },
  head: () => ({
    meta: [
      { title: "Dispatch Desk — Order Risk Dashboard" },
      { name: "description", content: "Daily order risk review for Flipkart and Meesho label PDFs." },
      { property: "og:title", content: "Dispatch Desk — Order Risk Dashboard" },
      { property: "og:description", content: "Daily order risk review for Flipkart and Meesho label PDFs." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});
