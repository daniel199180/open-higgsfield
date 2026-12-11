import { getRequestConfig } from "next-intl/server";
import { routing } from "@/i18n/routing";
import messages from "@/messages/es.json";

export default getRequestConfig(async () => ({
    locale: routing.defaultLocale,
    messages,
}));
