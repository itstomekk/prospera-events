import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import Index from "./pages/Index";
import SubmitEvent from "./pages/SubmitEvent";
import Admin from "./pages/Admin";
import EventDetail from "./pages/EventDetail";
import TvDisplay from "./pages/TvDisplay";
import TvRoatan from "./pages/TvRoatan";
import NotFound from "./pages/NotFound";
import GoatCounterPageviews from "./components/GoatCounterPageviews";

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        {/* GoatCounter SPA pageviews (skips /admin and TV boards) */}
        <GoatCounterPageviews />
        <Routes>
          <Route path="/" element={<Index />} />
          <Route path="/submit" element={<SubmitEvent />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/event/:slug" element={<EventDetail />} />
          <Route path="/tv" element={<TvDisplay />} />
          <Route path="/tvroatan" element={<TvRoatan />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
