import "./style.css";
export const metadata = {
  icons: { icon: "/icon.svg" },
  manifest: "/manifest.webmanifest",
  title: "PasarLoka · Banyuwangi",
  description: "Belanja dari UMKM Banyuwangi dan kelola kasir lokal",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
