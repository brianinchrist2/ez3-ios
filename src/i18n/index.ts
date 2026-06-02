import { createI18n } from 'vue-i18n'
import zhCn from './locales/zh-cn.json'
import en from './locales/en.json'

type MessageSchema = typeof zhCn

const messages = {
  'zh-CN': zhCn,
  'en': en,
}

const i18n = createI18n<MessageSchema>({
  legacy: false,
  locale: 'zh-CN', // 默认语言
  fallbackLocale: 'en',
  messages,
})

export default i18n
