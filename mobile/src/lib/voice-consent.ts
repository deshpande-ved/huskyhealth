// Asked once per login before anything goes to Gradium, with the website's words (VOICE_CONSENT in web/js/view.js).
// The answer lives in the Keychain until you log out or delete the account.
import { Alert } from 'react-native'
import * as SecureStore from 'expo-secure-store'
import { VOICE_CONSENT } from '../../../web/js/view.js'

const KEY = 'hh.voiceOk'

export async function askVoice(): Promise<boolean> {
  const saved = await SecureStore.getItemAsync(KEY).catch(() => null)
  if (saved === 'yes' || saved === 'no') return saved === 'yes'
  const ok = await new Promise<boolean>((done) => Alert.alert(VOICE_CONSENT.title, VOICE_CONSENT.body,
    [{ text: 'Not now', style: 'cancel', onPress: () => done(false) }, { text: 'Use Gradium', onPress: () => done(true) }]))
  await SecureStore.setItemAsync(KEY, ok ? 'yes' : 'no').catch(() => {})
  return ok
}

export const forgetVoice = () => SecureStore.deleteItemAsync(KEY).catch(() => {})
