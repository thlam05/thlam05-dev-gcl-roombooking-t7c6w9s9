import { Calendar, CalendarDays, Home, ShieldCheck, type LucideIcon } from "lucide-react";

// The app's name, locale and navigation. Every layout reads its links from here, so adding
// a page = adding its route in App.tsx AND an entry below.
export const site = {
  name: "GCL RoomBooking",
  description: "Book a study or meeting room at the library",
  // Used by lib/format.ts for every date, number and price on screen.
  locale: "en-GB",
  currency: "GBP",
};

export type NavItem = { title: string; href: string; icon: LucideIcon; role?: "member" | "staff" };
export type NavGroup = { label: string; items: NavItem[] };

// `role` hides a link from everyone below it: "member" needs any signed-in account, "staff"
// needs a staff account. Links without a role are public.
export const navigation: NavItem[] = [
  { title: "Rooms", href: "/", icon: Home },
  { title: "Calendar", href: "/calendar", icon: Calendar, role: "member" },
  { title: "My bookings", href: "/my-bookings", icon: CalendarDays, role: "member" },
  { title: "Staff", href: "/staff", icon: ShieldCheck, role: "staff" },
];
