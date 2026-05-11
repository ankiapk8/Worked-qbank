import { lazy, Suspense } from "react";
import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { createSyncStoragePersister } from "@tanstack/query-sync-storage-persister";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Layout } from "@/components/layout";
import { PageTransition } from "@/components/page-transition";
import { ClickRipple } from "@/components/click-ripple";
import { OfflineBanner } from "@/components/offline-indicator";
import { UpdateBanner } from "@/components/update-banner";
import { WhatsNewBanner } from "@/components/whats-new-banner";
import { ErrorBoundary } from "@/components/error-boundary";
import { SplashScreen } from "@/components/splash-screen";
import { OfflineQueueProvider } from "@/providers/offline-queue-provider";
import { PwaInstallProvider } from "@/providers/pwa-install-provider";
import { PwaInstallPrompt } from "@/components/pwa-install-prompt";
import { Loader2 } from "lucide-react";

// Dashboard stays eager — it's the landing page.
import Dashboard from "@/pages/dashboard";

// All other pages are lazy-loaded so they don't bloat the initial bundle.
// pdfjs-dist + tesseract.js only enter the bundle when Generate is visited.
const Generate        = lazy(() => import("@/pages/generate"));
const Decks           = lazy(() => import("@/pages/decks"));
const DeckDetail      = lazy(() => import("@/pages/deck-detail"));
const Practice        = lazy(() => import("@/pages/practice"));
const History         = lazy(() => import("@/pages/history"));
const QbankDetail     = lazy(() => import("@/pages/qbank-detail"));
const PracticeQbank   = lazy(() => import("@/pages/practice-qbank"));
const AdminFeedback   = lazy(() => import("@/pages/admin-feedback"));
const StudyPlannerTab = lazy(() =>
  import("@/pages/study-planner-tab").then(m => ({ default: m.StudyPlannerTab }))
);
const StudyDue  = lazy(() => import("@/pages/study-due"));
const NotFound  = lazy(() => import("@/pages/not-found"));

const ONE_WEEK = 1000 * 60 * 60 * 24 * 7;

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      gcTime: ONE_WEEK,
      staleTime: 1000 * 60 * 5,
      retry: (failureCount) => {
        if (typeof navigator !== "undefined" && !navigator.onLine) return false;
        return failureCount < 2;
      },
      networkMode: "offlineFirst",
    },
    mutations: {
      networkMode: "offlineFirst",
    },
  },
});

const persister = createSyncStoragePersister({
  storage: typeof window === "undefined" ? undefined : window.localStorage,
  key: "ankigen-cache-v1",
  throttleTime: 1000,
});

function PageLoader() {
  return (
    <div className="flex-1 flex items-center justify-center min-h-[40vh]">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground/60" />
    </div>
  );
}

function AppRouter() {
  return (
    <Layout>
      <ErrorBoundary>
        <PageTransition>
          <Suspense fallback={<PageLoader />}>
            <Switch>
              <Route path="/" component={Dashboard} />
              <Route path="/generate" component={Generate} />
              <Route path="/decks" component={Decks} />
              <Route path="/decks/:id" component={DeckDetail} />
              <Route path="/practice/:id" component={Practice} />
              <Route path="/history" component={History} />
              <Route path="/qbanks/:id" component={QbankDetail} />
              <Route path="/practice-qbank/:id" component={PracticeQbank} />
              <Route path="/planner" component={StudyPlannerTab} />
              <Route path="/study/due" component={StudyDue} />
              <Route component={NotFound} />
            </Switch>
          </Suspense>
        </PageTransition>
      </ErrorBoundary>
    </Layout>
  );
}

function AppContent() {
  return (
    <PwaInstallProvider>
    <OfflineQueueProvider>
    <SplashScreen>
      <>
        <OfflineBanner />
        <UpdateBanner />
        <WhatsNewBanner />
        <AppRouter />
        <ClickRipple />
        <PwaInstallPrompt />
        <Toaster />
      </>
    </SplashScreen>
    </OfflineQueueProvider>
    </PwaInstallProvider>
  );
}

function App() {
  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister,
        maxAge: ONE_WEEK,
        buster: "v1",
        dehydrateOptions: {
          shouldDehydrateQuery: (q) => {
            const key = q.queryKey?.[0];
            if (typeof key !== "string") return false;
            return (
              key.includes("/decks") ||
              key.includes("/cards") ||
              key.includes("listDecks") ||
              key.includes("getDeck") ||
              key.includes("listDeckCards") ||
              key.includes("/qbanks") ||
              key.includes("listQbanks") ||
              key.includes("getQbank")
            );
          },
        },
      }}
    >
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <Suspense fallback={<PageLoader />}>
            <Switch>
              <Route path="/admin/feedback-9x7k" component={AdminFeedback} />
              <Route component={AppContent} />
            </Switch>
          </Suspense>
        </WouterRouter>
      </TooltipProvider>
    </PersistQueryClientProvider>
  );
}

export default App;
