import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Icon from '@react-native-vector-icons/ionicons';

/**
 * A small "VIP" star badge — shown next to a person's name wherever
 * they match one of the viewer's own VIP persons (see useVipUserIds).
 * Renders nothing when not visible, so it never affects layout for a
 * non-VIP person.
 */
const VipBadge = ({ visible, style }) => {
  if (!visible) return null;
  return (
    <View style={[styles.badge, style]}>
      <Icon name="star" size={11} color="#B45309" />
      <Text style={styles.text}>VIP</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: '#FEF3C7', borderRadius: 8, paddingHorizontal: 6, paddingVertical: 2 },
  text: { fontSize: 9.5, fontWeight: '800', color: '#B45309' },
});

export default VipBadge;
