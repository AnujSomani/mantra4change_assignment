import { ReportModeProvider } from "./report-mode.tsx";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { DataHealth } from "./data-health.tsx";
import { App } from "./app.tsx";
import { ReviewChat } from "./review-chat.tsx";
import { GrantAssistant } from "./grant-assistant.tsx";
import "./styles.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false },
  },
});
const root = document.getElementById("root");
if (!root) throw new Error("Missing application root.");

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ReportModeProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<App />} />
            <Route path="/monthly-review" element={<App monthly />} />
            <Route path="/data-health" element={<DataHealth />} />
            <Route path="/review-chat" element={<ReviewChat />} />
            <Route path="/grants" element={<GrantAssistant />} />
            <Route
              path="*"
              element={
                <main className="missing-page">
                  <h1>Page not found</h1>
                  <a href="/">Open program review</a>
                </main>
              }
            />
          </Routes>
        </BrowserRouter>
      </ReportModeProvider>
    </QueryClientProvider>
  </StrictMode>,
);
