import "./globals.css";
import { UpdateNotice } from "@/components/UpdateNotice";
import { Bounce } from "@/components/Bounce";

export const metadata = { title: "Photo delivery" };
export const viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Bounce>{children}</Bounce>
        <UpdateNotice />
      </body>
    </html>
  );
}
