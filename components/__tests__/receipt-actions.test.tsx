import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { Pressable, Text } from "react-native";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { MUIProvider, useMUI } from "@/components/MaterialUI";

jest.mock("expo-print", () => ({
  printAsync: jest.fn().mockResolvedValue(undefined),
  printToFileAsync: jest.fn().mockResolvedValue({ uri: "file:///cache/receipt.pdf" }),
}));
jest.mock("expo-sharing", () => ({
  isAvailableAsync: jest.fn().mockResolvedValue(true),
  shareAsync: jest.fn().mockResolvedValue(undefined),
}));

function Harness() {
  const { showOrderReceipt } = useMUI();
  return (
    <Pressable
      onPress={() =>
        showOrderReceipt({
          orderId: "order-1234567890",
          items: [{ title: "Clean Code", author: "Robert C. Martin", price: 500 }],
          total: 500,
          method: "esewa",
          date: "2026-03-10",
          status: "confirmed",
        })
      }
    >
      <Text>open-receipt</Text>
    </Pressable>
  );
}

describe("order receipt actions", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("generates a PDF and opens the share sheet on Download", async () => {
    const screen = render(
      <MUIProvider>
        <Harness />
      </MUIProvider>,
    );

    fireEvent.press(screen.getByText("open-receipt"));
    fireEvent.press(screen.getByText("Download"));

    await waitFor(() => expect(Print.printToFileAsync).toHaveBeenCalledTimes(1));
    expect(Sharing.shareAsync).toHaveBeenCalledWith(
      "file:///cache/receipt.pdf",
      expect.objectContaining({ mimeType: "application/pdf" }),
    );
  });

  it("opens the print dialog on Print and no longer just closes the sheet", async () => {
    const screen = render(
      <MUIProvider>
        <Harness />
      </MUIProvider>,
    );

    fireEvent.press(screen.getByText("open-receipt"));
    fireEvent.press(screen.getByText("Print"));

    await waitFor(() => expect(Print.printAsync).toHaveBeenCalledTimes(1));
    const html = (Print.printAsync as jest.Mock).mock.calls[0][0].html as string;
    expect(html).toContain("Clean Code");
    expect(html).toContain("Rs. 500");
    // The receipt stays open so the user can also print after downloading.
    expect(screen.getByText("Print")).toBeTruthy();
  });

  it("surfaces a failure instead of silently closing", async () => {
    (Print.printToFileAsync as jest.Mock).mockRejectedValueOnce(new Error("printer offline"));
    const screen = render(
      <MUIProvider>
        <Harness />
      </MUIProvider>,
    );

    fireEvent.press(screen.getByText("open-receipt"));
    fireEvent.press(screen.getByText("Download"));

    await waitFor(() => expect(screen.getByText("printer offline")).toBeTruthy());
  });
});
