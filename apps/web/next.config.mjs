const apiBase =
  process.env.API_INTERNAL_URL?.trim().replace(/\/$/, "") ||
  (process.env.PILOT_COMPOSE === "1"
    ? "http://api:4210"
    : "http://127.0.0.1:4210");

export default {
  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination: apiBase + "/api/v1/:path*",
      },
    ];
  },
  devIndicators: false,
};
