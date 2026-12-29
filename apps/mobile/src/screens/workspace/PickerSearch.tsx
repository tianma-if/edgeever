import { useEffect, useRef, useState, type ReactNode } from "react";
import { Keyboard, KeyboardAvoidingView, Modal, type ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Search, X } from "../../components/icons";
import { Pressable, Text, TextInput } from "../../components/LocalizedText";
import { styles } from "../workspace-styles";

export const PickerModal = ({ children, onClose, visible }: {
  children: ReactNode;
  onClose: () => void;
  visible: boolean;
}) => (
  <Modal animationType="fade" onRequestClose={onClose} statusBarTranslucent transparent visible={visible}>
    <KeyboardAvoidingView behavior="padding" style={styles.viewBody}>
      {children}
    </KeyboardAvoidingView>
  </Modal>
);

export const usePickerSearch = (visible: boolean) => {
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<ScrollView>(null);
  const [searchText, setSearchText] = useState("");
  const [focused, setFocused] = useState(false);
  const isSearching = focused || searchText.trim().length > 0;

  useEffect(() => {
    if (!visible) {
      setFocused(false);
      setSearchText("");
    }
  }, [visible]);

  useEffect(() => {
    if (isSearching) {
      scrollRef.current?.scrollTo({ animated: false, y: 0 });
    }
  }, [isSearching, searchText]);

  const exitSearch = () => {
    scrollRef.current?.scrollTo({ animated: false, y: 0 });
    Keyboard.dismiss();
    setFocused(false);
    setSearchText("");
  };
  const sheetStyle = [
    { paddingBottom: Math.max(12, insets.bottom) },
    isSearching && styles.pickerSheetExpanded,
    isSearching && { marginTop: Math.max(12, insets.top) },
  ];

  return { exitSearch, isSearching, scrollRef, searchText, setFocused, setSearchText, sheetStyle };
};

export const PickerSearchBar = ({
  children,
  disabled = false,
  onFocus,
  onSubmitEditing,
  placeholder = "搜索笔记本",
  search,
}: {
  children?: ReactNode;
  disabled?: boolean;
  onFocus?: () => void;
  onSubmitEditing?: () => void;
  placeholder?: string;
  search: ReturnType<typeof usePickerSearch>;
}) => (
  <View style={styles.pickerSearchRow}>
    <View style={[styles.notebookPickerSearchBox, styles.pickerSearchBox]}>
      <Search color="#64748b" size={18} />
      <TextInput
        accessibilityLabel={placeholder}
        autoCapitalize="none"
        autoCorrect={false}
        editable={!disabled}
        onChangeText={search.setSearchText}
        onFocus={() => {
          onFocus?.();
          search.setFocused(true);
        }}
        onSubmitEditing={onSubmitEditing}
        placeholder={placeholder}
        placeholderTextColor="#94a3b8"
        returnKeyType={onSubmitEditing ? "done" : "search"}
        style={styles.notebookPickerSearchInput}
        value={search.searchText}
      />
      {children ?? (search.searchText ? (
        <Pressable disabled={disabled} hitSlop={6} onPress={() => search.setSearchText("")}>
          <X color="#64748b" size={18} />
        </Pressable>
      ) : null)}
    </View>
    {search.isSearching ? (
      <Pressable accessibilityLabel="取消" accessibilityRole="button" disabled={disabled} onPress={search.exitSearch} style={styles.mobileSearchCancelButton}>
        <Text style={styles.mobileSearchCancelText}>取消</Text>
      </Pressable>
    ) : null}
  </View>
);
