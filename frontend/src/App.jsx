import AppRouter from "./routes/AppRouter";
import { usePageNavigation } from "./routes/pageNavigation";
import { ToastProvider } from "./components/ui";

export default function App({ initialData }) {
  const { data, visit } = usePageNavigation(initialData);
  // The key gives every visit a fresh page, as a full load did; toasts outlive it.
  return (
    <ToastProvider>
      <AppRouter key={visit} initialData={data} />
    </ToastProvider>
  );
}
