import "./globals.css";
import { UpdateNotice } from "@/components/UpdateNotice";

export const metadata = { title: "Photo delivery" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <UpdateNotice />
      </body>
    </html>
  );
}
