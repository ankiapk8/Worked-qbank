import { Link, useLocation } from "wouter";
import { LayoutDashboard, Library, Sparkles, History } from "lucide-react";

const NAV_ITEMS = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/decks", label: "Library", icon: Library },
  { href: "/generate", label: "Generate", icon: Sparkles, highlight: true },
  { href: "/history", label: "History", icon: History },
];

export function BottomNav() {
  const [location] = useLocation();

  return (
    <nav
      className="lg:hidden fixed bottom-0 left-0 right-0 z-50 flex items-stretch border-t border-border/40"
      style={{
        paddingBottom: "env(safe-area-inset-bottom, 0px)",
        background: "hsl(var(--background)/0.88)",
        backdropFilter: "blur(24px) saturate(1.6)",
        WebkitBackdropFilter: "blur(24px) saturate(1.6)",
        boxShadow: "0 -1px 0 hsl(var(--border)/0.5), 0 -4px 20px hsl(var(--shadow-color)/0.08)",
      }}
    >
      {NAV_ITEMS.map(({ href, label, icon: Icon, highlight }) => {
        const isActive = href === "/" ? location === "/" : location.startsWith(href);
        return (
          <Link key={href} href={href} className="flex-1">
            <span
              className={`relative flex flex-col items-center justify-center gap-0.5 py-2 px-1 w-full transition-all duration-200 ${
                highlight
                  ? isActive
                    ? "text-white"
                    : "text-primary"
                  : isActive
                  ? "text-primary"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {/* Active top indicator for non-highlight items */}
              {!highlight && isActive && (
                <span className="absolute top-0 left-1/2 -translate-x-1/2 h-0.5 w-7 rounded-b-full bg-primary" />
              )}

              {highlight ? (
                <span
                  className={`h-10 w-10 rounded-2xl flex items-center justify-center transition-all duration-200 ${
                    isActive
                      ? "bg-gradient-to-b from-primary to-primary/85 shadow-[0_2px_0_hsl(var(--primary)/0.45),0_4px_12px_hsl(var(--primary)/0.35)] scale-105"
                      : "bg-primary/10 hover:bg-primary/15"
                  }`}
                >
                  <Icon
                    className={`h-5 w-5 transition-transform duration-200 ${
                      isActive ? "text-white scale-110" : "text-primary"
                    }`}
                  />
                </span>
              ) : (
                <span
                  className={`h-8 w-8 rounded-xl flex items-center justify-center transition-all duration-200 ${
                    isActive ? "bg-primary/10" : ""
                  }`}
                >
                  <Icon
                    className={`h-5 w-5 transition-transform duration-200 ${
                      isActive ? "scale-110" : ""
                    }`}
                  />
                </span>
              )}
              <span
                className={`text-[10px] font-semibold leading-none transition-colors duration-200 ${
                  isActive ? (highlight ? "text-white" : "text-primary") : ""
                }`}
              >
                {label}
              </span>
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
