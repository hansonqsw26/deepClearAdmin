import React from "react";
import { useTranslation } from "react-i18next";

const Footer = () => {
  const { t } = useTranslation();
  return (
    <div className="footer">
      <div className="copyright">
        <p>{t("nav.footer", { year: new Date().getFullYear() })}</p>
      </div>
    </div>
  );
};

export default Footer;
