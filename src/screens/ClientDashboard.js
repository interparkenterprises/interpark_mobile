// src/screens/ClientDashboard.js
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { createBottomTabNavigator, BottomTabBar } from '@react-navigation/bottom-tabs';
import { createStackNavigator } from '@react-navigation/stack';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import PropertiesList from './PropertiesList';
import Preferences from './Preferences';
import ChatList from './ChatList';
import ChatRooms from './ChatRooms';
import ProfileRouter from './ProfileRouter';
import PropertyDetails from './PropertyDetails';
import Connections from './Connections';
import FollowUpdates from './FollowUpdates';
import TrialBanner from '../components/TrialBanner';

const C = { primary: '#1B7089', surface: '#FFFFFF', muted: '#9AA6A5', line: '#E1E7E6' };

const Tab = createBottomTabNavigator();
const Stack = createStackNavigator();

const TAB_CONTENT_HEIGHT = 56;

// Profile tab removed from the bottom bar.
const TABS = [
  { name: 'PropertiesList', label: 'Explore', component: PropertiesList, icon: 'home-outline', iconFocused: 'home' },
  { name: 'Preferences', label: 'Saved', component: Preferences, icon: 'heart-outline', iconFocused: 'heart' },
  { name: 'ChatList', label: 'Messages', component: ChatList, icon: 'chatbubble-ellipses-outline', iconFocused: 'chatbubble-ellipses' },
];

const TabBarWithBanner = (props) => {
  const { state, descriptors } = props;
  const focused = descriptors[state.routes[state.index].key]?.options;
  const barHidden = StyleSheet.flatten(focused?.tabBarStyle)?.display === 'none';
  return (
    <View>
      {barHidden ? null : <TrialBanner />}
      <BottomTabBar {...props} />
    </View>
  );
};

function ClientTabs() {
  const insets = useSafeAreaInsets();
  const tabBarStyle = [
    styles.tabBar,
    { height: TAB_CONTENT_HEIGHT + insets.bottom, paddingBottom: insets.bottom + 6 },
  ];

  return (
    <Tab.Navigator
      tabBar={(props) => <TabBarWithBanner {...props} />}
      screenOptions={({ route }) => {
        const tab = TABS.find((t) => t.name === route.name);
        return {
          headerShown: false,
          tabBarActiveTintColor: C.primary,
          tabBarInactiveTintColor: C.muted,
          tabBarStyle,
          tabBarItemStyle: styles.tabItem,
          tabBarLabelStyle: styles.tabLabel,
          tabBarIcon: ({ focused, color, size }) => (
            <Ionicons name={focused ? tab.iconFocused : tab.icon} size={size ?? 22} color={color} />
          ),
          tabBarLabel: ({ color }) => (
            <Text style={[styles.tabLabel, { color }]} numberOfLines={1}>{tab.label}</Text>
          ),
        };
      }}
    >
      {TABS.map(({ name, component }) => (
        <Tab.Screen key={name} name={name} component={component} />
      ))}
    </Tab.Navigator>
  );
}

// Tabs live inside a stack so a conversation opens ABOVE them (one screen per
// chatRoomId), exactly like AgentDashboard. PropertyDetails is registered here
// too, so the "Enquiry about" card in a chat opens the listing on top of the
// chat and Back returns to it.
// Connections is the client's "Following" list (the agents / landlords they
// follow); FollowUpdates is the inbox of new listings from those agents.
// Profile is no longer a tab, but stays registered here as a stack screen so it
// can still be opened with navigation.navigate('Profile') from anywhere.
export default function ClientDashboard() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="ClientDashboardTabs" component={ClientTabs} />
      <Stack.Screen
        name="ChatRooms"
        component={ChatRooms}
        getId={({ params }) => (params?.chatRoomId ? String(params.chatRoomId) : undefined)}
      />
      <Stack.Screen name="PropertyDetails" component={PropertyDetails} />
      <Stack.Screen name="Connections" component={Connections} />
      <Stack.Screen name="FollowUpdates" component={FollowUpdates} />
      <Stack.Screen name="Profile" component={ProfileRouter} />
    </Stack.Navigator>
  );
}

const styles = StyleSheet.create({
  tabBar: { paddingTop: 8, backgroundColor: C.surface, borderTopWidth: 1, borderTopColor: C.line, elevation: 8 },
  tabItem: { paddingVertical: 2 },
  tabLabel: { fontSize: 11.5, fontWeight: '700', marginTop: 2 },
});