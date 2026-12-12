// Admin sign-in gate (new: the Lovable site's /admin had no login). Password login, or a one-time
// email link when email sending is configured. A link opened from email lands here with ?token= and
// is only used after a click (mail scanners that prefetch links cannot spend it).
import { useEffect, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, Loader2, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";

export const SignOutButton = ({ onDone }: { onDone?: () => void }) => (
  <Button
    variant="ghost"
    size="sm"
    onClick={async () => {
      await api.logout().catch(() => null);
      onDone ? onDone() : window.location.reload();
    }}
  >
    <LogOut className="h-4 w-4 mr-1" />
    Sign out
  </Button>
);

const AdminLogin = ({ children }: { children: ReactNode }) => {
  const [params, setParams] = useSearchParams();
  const token = params.get("token");
  const [state, setState] = useState<{ loading: boolean; admin: boolean; magic: boolean }>({
    loading: true,
    admin: false,
    magic: false,
  });
  const [password, setPassword] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const refresh = () =>
    api
      .session()
      .then((s) => setState({ loading: false, admin: s.admin, magic: s.magic_link }))
      .catch(() => setState({ loading: false, admin: false, magic: false }));

  useEffect(() => {
    refresh();
  }, []);

  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    setMessage(null);
    try {
      await fn();
      after?.();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (state.loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }
  if (state.admin) return <>{children}</>;

  return (
    <div className="min-h-screen bg-background flex items-start justify-center px-4 py-16">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-lg flex items-center gap-2">
            <Link to="/" aria-label="Back to calendar">
              <ArrowLeft className="h-4 w-4" />
            </Link>
            Admin sign in
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {token ? (
            <Button
              className="w-full"
              disabled={busy}
              onClick={() =>
                run(
                  () => api.verifyMagicLink(token),
                  () => {
                    params.delete("token");
                    setParams(params, { replace: true });
                    refresh();
                  },
                )
              }
            >
              {busy ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : null}
              Confirm sign in
            </Button>
          ) : (
            <>
              <form
                className="space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  run(() => api.login(password), refresh);
                }}
              >
                <Input
                  type="password"
                  placeholder="Admin password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <Button type="submit" className="w-full" disabled={busy || !password}>
                  Sign in
                </Button>
              </form>
              {state.magic && (
                <form
                  className="space-y-2 border-t pt-4"
                  onSubmit={(e) => {
                    e.preventDefault();
                    run(
                      () => api.requestMagicLink(email),
                      () => setMessage("If that address is an admin, a sign-in link is on its way."),
                    );
                  }}
                >
                  <Input
                    type="email"
                    placeholder="Admin email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                  <Button type="submit" variant="outline" className="w-full" disabled={busy || !email}>
                    Email me a sign-in link
                  </Button>
                </form>
              )}
            </>
          )}
          {message && <p className="text-sm text-muted-foreground">{message}</p>}
        </CardContent>
      </Card>
    </div>
  );
};

export default AdminLogin;
