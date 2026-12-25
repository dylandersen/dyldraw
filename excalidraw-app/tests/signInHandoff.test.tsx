import { fireEvent, render, screen } from "@testing-library/react";
import { vi } from "vitest";

import {
  SignInHandoff,
  getSignInAddress,
  getSignInErrorMessage,
  parseSignInRequest,
} from "../desktop/SignInHandoff";

const { signInWithPopup } = vi.hoisted(() => ({ signInWithPopup: vi.fn() }));

vi.mock("firebase/app", () => ({ initializeApp: vi.fn(() => ({})) }));
vi.mock("firebase/auth", () => ({
  initializeAuth: vi.fn(() => ({})),
  inMemoryPersistence: {},
  browserPopupRedirectResolver: {},
  signInWithPopup,
  GoogleAuthProvider: class {
    static credentialFromResult = (result: any) => result.credential;
    setCustomParameters() {}
  },
}));

const STATE = "Ab0_-".repeat(9).slice(0, 43);

describe("the request of the Mac app", () => {
  it("takes a port and a state", () => {
    for (const port of [1024, 49152, 65535]) {
      expect(parseSignInRequest(`${port}.${STATE}`)).toEqual({
        port,
        state: STATE,
      });
    }
  });

  it.each([
    ["nothing", ""],
    ["no state", "49152."],
    ["no port", `.${STATE}`],
    ["a port for the system", `1023.${STATE}`],
    ["a port that doesn't exist", `65536.${STATE}`],
    ["a port with zeros before it", `08080.${STATE}`],
    ["a port that isn't one", `4915e.${STATE}`],
    ["another address", `49152@example.com.${STATE}`],
    ["a short state", `49152.${STATE.slice(1)}`],
    ["a long state", `49152.${STATE}a`],
    ["other characters", `49152.${STATE.slice(1)}+`],
    ["something before it", ` 49152.${STATE}`],
    ["something after it", `49152.${STATE}\n`],
    ["more parts", `49152.${STATE}.x`],
  ])("refuses %s", (_, request) => {
    expect(parseSignInRequest(request)).toBeNull();
  });
});

describe("the address it goes back to", () => {
  it("is on this Mac and has everything in it", () => {
    const address = new URL(
      getSignInAddress(
        { port: 49152, state: STATE },
        { idToken: "a.b+c/d=&state=x", accessToken: "ya29 #1" },
      ),
    );
    expect(address.origin).toBe("http://127.0.0.1:49152");
    expect(address.pathname).toBe("/");
    expect(address.hash).toBe("");
    expect(Object.fromEntries(address.searchParams)).toEqual({
      state: STATE,
      id_token: "a.b+c/d=&state=x",
      access_token: "ya29 #1",
    });
    expect(address.searchParams.getAll("state")).toEqual([STATE]);
  });

  it("leaves out an access token there isn't", () => {
    expect(
      getSignInAddress({ port: 1024, state: STATE }, { idToken: "id" }),
    ).toBe(`http://127.0.0.1:1024/?state=${STATE}&id_token=id`);
  });
});

describe("the page", () => {
  it("offers nothing to sign in with if the link is wrong", () => {
    render(<SignInHandoff request="80.x" />);
    expect(screen.queryByRole("button")).toBeNull();
    screen.getByText("This link doesn't work");
  });

  it("says what went wrong, without writing down what came with it", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = {
      code: "auth/popup-blocked",
      customData: { _tokenResponse: { oauthIdToken: "secret" } },
    };
    signInWithPopup.mockRejectedValueOnce(error);
    render(<SignInHandoff request={`49152.${STATE}`} />);
    const button = screen.getByRole("button", { name: "Continue with Google" });
    fireEvent.click(button);
    expect(
      await screen.findByText(getSignInErrorMessage(error)!),
    ).not.toBeNull();
    expect(button.getAttribute("aria-disabled")).toBe("false");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("secret");
    warn.mockRestore();
  });
});
