import { StyleSheet } from 'react-native'

export const colors = {
  page: '#f2f2f7',
  card: '#ffffff',
  text: '#1c1c1e',
  muted: 'rgba(60, 60, 67, 0.6)',
  accent: '#007aff',
  danger: '#ff3b30',
  paid: '#34c759',
  line: '#d1d1d6',
}

export const spacing = { sm: 8, md: 16, lg: 24 }

export const shared = StyleSheet.create({
  title: { fontSize: 17, fontWeight: '600', color: colors.text },
  caption: { fontSize: 13, color: colors.muted },
})
