export default {
  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination:
          process.env.PILOT_COMPOSE === "1"
            ? "http://api:4210/api/v1/:path*"
            : "http://127.0.0.1:4210/api/v1/:path*",
      },
    ];
  },
  devIndicators: false,
};
