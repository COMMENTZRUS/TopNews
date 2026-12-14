import React, { createContext, useContext, useMemo, useState, ReactNode } from "react";
import type { ItemBountyInfo } from "../../components/commentProtocol/BountyBadge";

interface PopupContextType {
  isPopupOpen: boolean;
  setPopupOpen: (isOpen: boolean) => void;
  usernameInput: string;
  setUsernameInput: (usernameInput: string) => void;
  itemComments: string[] | undefined;
  setItemComments: (itemComments: string[] | undefined) => void;
  activeItemBounty: ItemBountyInfo | null;
  setActiveItemBounty: (bounty: ItemBountyInfo | null) => void;
}

const PopupContext = createContext<PopupContextType | null>(null);

interface PopupProviderProps {
  children: ReactNode;
}

export const PopupProvider: React.FC<PopupProviderProps> = ({ children }) => {
  const [isPopupOpen, setPopupOpen] = useState<boolean>(false);
  const [usernameInput, setUsernameInput] = useState<string>("");
  const [itemComments, setItemComments] = useState<string[] | undefined>([]);
  const [activeItemBounty, setActiveItemBounty] = useState<ItemBountyInfo | null>(null);

  const value = useMemo<PopupContextType>(
    () => ({
      isPopupOpen,
      setPopupOpen,
      usernameInput,
      setUsernameInput,
      itemComments,
      setItemComments,
      activeItemBounty,
      setActiveItemBounty,
    }),
    [isPopupOpen, usernameInput, itemComments, activeItemBounty],
  );

  return <PopupContext.Provider value={value}>{children}</PopupContext.Provider>;
};

export const usePopup = (): PopupContextType => {
  const context = useContext(PopupContext);
  if (!context) {
    throw new Error("usePopup must be used within a PopupProvider");
  }
  return context;
};
