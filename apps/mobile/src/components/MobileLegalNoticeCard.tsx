import { useState } from "react";
import {
  EDGEEVER_COPYRIGHT_NOTICE,
  EDGEEVER_LICENSE_SPDX,
  EDGEEVER_LICENSE_URL,
  EDGEEVER_SOURCE_URL,
  getEdgeEverTrademarkUrl,
} from "@edgeever/shared/mobile-native";
import { Linking, Modal, StyleSheet, View } from "react-native";
import { ExternalLink, X } from "./icons";
import { Pressable, Text } from "./LocalizedText";
import { getMobileCatalog, useMobileLocale } from "../lib/mobile-locale";
import { resolveMobileThemeStyles, useMobileTheme, type MobileResolvedTheme } from "../lib/mobile-theme";

const baseStyles = StyleSheet.create({
  footer: {
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 12,
    paddingTop: 6,
  },
  footerLinksRow: {
    alignItems: "center",
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    justifyContent: "center",
  },
  footerText: {
    color: "#94a3b8",
    fontSize: 11,
    lineHeight: 16,
    textAlign: "center",
  },
  footerAction: {
    color: "#64748b",
    fontSize: 11,
    lineHeight: 16,
  },
  backdrop: {
    alignItems: "center",
    backgroundColor: "rgba(15, 23, 42, 0.42)",
    flex: 1,
    justifyContent: "center",
    padding: 20,
  },
  dialog: {
    backgroundColor: "#ffffff",
    borderColor: "#e2e8f0",
    borderRadius: 14,
    borderWidth: 1,
    gap: 10,
    maxWidth: 400,
    padding: 18,
    width: "100%",
  },
  dialogHeader: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
  },
  dialogTitle: {
    color: "#2a3037",
    flex: 1,
    fontSize: 15,
    fontWeight: "700",
  },
  closeButton: {
    alignItems: "center",
    borderRadius: 8,
    height: 32,
    justifyContent: "center",
    width: 32,
  },
  copyright: {
    color: "#475569",
    fontSize: 12,
    fontWeight: "500",
    lineHeight: 18,
  },
  body: {
    color: "#334155",
    fontSize: 12,
    lineHeight: 18,
  },
  muted: {
    color: "#64748b",
    fontSize: 12,
    lineHeight: 18,
  },
  links: {
    borderTopColor: "#f1f5f9",
    borderTopWidth: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 14,
    marginTop: 2,
    paddingTop: 12,
  },
  linkButton: {
    alignItems: "center",
    flexDirection: "row",
    gap: 4,
  },
  linkText: {
    color: "#334155",
    fontSize: 12,
    fontWeight: "600",
    textDecorationLine: "underline",
  },
});

let styles = baseStyles;
let stylesTheme: MobileResolvedTheme = "light";

const refreshStyles = (theme: MobileResolvedTheme) => {
  if (stylesTheme !== theme) {
    styles = resolveMobileThemeStyles(baseStyles, theme);
    stylesTheme = theme;
  }
};

const openLegalUrl = (url: string) => {
  void Linking.openURL(url).catch(() => undefined);
};

export const MobileLegalNoticeCard = () => {
  const [open, setOpen] = useState(false);
  const { resolvedTheme } = useMobileTheme();
  const { resolvedLocale } = useMobileLocale();
  refreshStyles(resolvedTheme);
  const legal = getMobileCatalog(resolvedLocale).legal;
  const trademarkUrl = getEdgeEverTrademarkUrl(resolvedLocale);

  return (
    <>
      <View style={styles.footer}>
        <Text style={styles.footerText}>{EDGEEVER_COPYRIGHT_NOTICE}</Text>
        <View style={styles.footerLinksRow}>
          <Pressable accessibilityRole="button" hitSlop={6} onPress={() => setOpen(true)}>
            <Text style={styles.footerAction}>{EDGEEVER_LICENSE_SPDX}</Text>
          </Pressable>
          <Text style={styles.footerText}>·</Text>
          <Pressable accessibilityRole="link" hitSlop={6} onPress={() => openLegalUrl(EDGEEVER_SOURCE_URL)}>
            <Text style={styles.footerAction}>{legal.sourceCode}</Text>
          </Pressable>
        </View>
      </View>

      <Modal animationType="fade" onRequestClose={() => setOpen(false)} transparent visible={open}>
        <Pressable onPress={() => setOpen(false)} style={styles.backdrop}>
          <Pressable onPress={(event) => event.stopPropagation()} style={styles.dialog}>
            <View style={styles.dialogHeader}>
              <Text style={styles.dialogTitle}>{legal.title}</Text>
              <Pressable accessibilityRole="button" hitSlop={10} onPress={() => setOpen(false)} style={styles.closeButton}>
                <X color="#64748b" size={18} />
              </Pressable>
            </View>
            <Text style={styles.copyright}>{EDGEEVER_COPYRIGHT_NOTICE}</Text>
            <Text style={styles.body}>{legal.summary}</Text>
            <Text style={styles.muted}>{legal.networkSourceOffer}</Text>
            <View style={styles.links}>
              <Pressable accessibilityRole="link" onPress={() => openLegalUrl(EDGEEVER_LICENSE_URL)} style={styles.linkButton}>
                <Text style={styles.linkText}>{legal.viewLicense}</Text>
                <ExternalLink color="#64748b" size={12} />
              </Pressable>
              <Pressable accessibilityRole="link" onPress={() => openLegalUrl(EDGEEVER_SOURCE_URL)} style={styles.linkButton}>
                <Text style={styles.linkText}>{legal.sourceCode}</Text>
                <ExternalLink color="#64748b" size={12} />
              </Pressable>
              <Pressable accessibilityRole="link" onPress={() => openLegalUrl(trademarkUrl)} style={styles.linkButton}>
                <Text style={styles.linkText}>{legal.trademarkPolicy}</Text>
                <ExternalLink color="#64748b" size={12} />
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
};
