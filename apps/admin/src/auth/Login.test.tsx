import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { DEMO_LOGINS } from "@aura/shared/local";
import { Login } from "./Login";

vi.mock("./Session", () => ({ useSession: () => ({ enter: vi.fn() }) }));
vi.mock("../api/client", () => ({ authApi: vi.fn() }));

/** The sign-in page after the server has answered with this test password. */
function page(password: string | null) {
  const client = new QueryClient();
  client.setQueryData(["test-login"], { password });
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <Login />
    </QueryClientProvider>,
  );
}

it("shows the staff test logins only when the demo data is loaded", () => {
  const html = page("test-1a2b3c4d");
  expect(html).toContain("test-1a2b3c4d");
  for (const { email } of DEMO_LOGINS.staff) expect(html).toContain(`</span>${email}`);
  expect(page(null)).not.toContain("Test logins");
});
