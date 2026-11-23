import React from 'react';
import { createStackNavigator } from '@react-navigation/stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons as Icon } from '@expo/vector-icons';

import { useAuth } from '../contexts/AuthContext';
import { getAccountKind } from '../utils/roles';

// Import screens
import PropertiesList from './PropertiesList';
import AddProperty from './AddProperty';
import ChatRooms from './ChatRooms';
import ChatList from './ChatList';
import ProfileRouter from './ProfileRouter';
import AgentDashboardScreen from './AgentDashboardScreen';
import AIProcessingScreen from './AIProcessingScreen';
import PropertyDetails from './PropertyDetails';
import Connections from './Connections';

const Stack = createStackNavigator();
const Tab = createBottomTabNavigator();

// Stack Navigator for the Profile tab.
// The route name stays "AgentProfile". ProfileRouter decides which screen to
// render. AgentDashboardScreen is registered here too, so the profile screen
// can open it on top of the profile.
function AgentStackNavigator() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="AgentProfile" component={ProfileRouter} />
      <Stack.Screen name="AgentDashboardScreen" component={AgentDashboardScreen} />
    </Stack.Navigator>
  );
}

// Stack Navigator for AddProperty to handle AI Processing
function AddPropertyStackNavigator() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="AddPropertyMain" component={AddProperty} />
      <Stack.Screen
        name="AIProcessing"
        component={AIProcessingScreen}
        options={{
          gestureEnabled: false, // Prevent swipe back during processing
        }}
      />
    </Stack.Navigator>
  );
}

// Tab Navigator Component
function TabNavigator() {
  const { user } = useAuth();

  // Agents and landlords can add properties and manage their own listings.
  // Anyone else (e.g. a client who somehow lands in this dashboard) never
  // gets the Add Property or Dashboard tabs.
  const canUpload = getAccountKind(user) !== 'CLIENT';

  // ChatRooms is NOT a tab. It is one conversation and needs params
  // (chatRoomId, clientId, agentLandlordId), so it lives in the stack below.
  // As a tab it stayed mounted and kept the previous chat's state.
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        tabBarIcon: ({ color, size }) => {
          let iconName;

          if (route.name === 'PropertiesList') {
            iconName = 'home-outline';
          } else if (route.name === 'AddProperty') {
            iconName = 'add-circle-outline';
          } else if (route.name === 'AgentDashboardScreen') {
            iconName = 'grid-outline';
          } else if (route.name === 'ChatList') {
            iconName = 'chatbubble-ellipses-outline';
          } else if (route.name === 'Profile') {
            iconName = 'person-circle-outline';
          }

          return <Icon name={iconName} size={size} color={color} />;
        },
        tabBarActiveTintColor: '#005478',
        tabBarInactiveTintColor: 'gray',
        headerShown: false,
      })}
    >
      <Tab.Screen name="PropertiesList" component={PropertiesList} />
      {canUpload ? (
        <Tab.Screen
          name="AddProperty"
          component={AddPropertyStackNavigator}
          options={{ tabBarLabel: 'Add Property' }}
        />
      ) : null}
      {canUpload ? (
        <Tab.Screen
          name="AgentDashboardScreen"
          component={AgentDashboardScreen}
          options={{ tabBarLabel: 'Dashboard' }}
        />
      ) : null}
      <Tab.Screen name="ChatList" component={ChatList} options={{ tabBarLabel: 'Messages' }} />
      <Tab.Screen name="Profile" component={AgentStackNavigator} />
    </Tab.Navigator>
  );
}

// Main AgentDashboard with Stack Navigator for overall structure.
// Each conversation opens as its own stack screen (one per chatRoomId), so
// chats never share state and Back returns to the list.
// PropertyDetails is registered here too, so the "Enquiry about" card in a
// chat opens the listing on top of the chat and Back returns to it.
// Connections (Following / Followers) opens on top of everything, so Back
// returns to wherever it was opened from.
export default function AgentDashboard() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="AgentDashboardTabs" component={TabNavigator} />
      <Stack.Screen
        name="ChatRooms"
        component={ChatRooms}
        getId={({ params }) => (params?.chatRoomId ? String(params.chatRoomId) : undefined)}
      />
      <Stack.Screen name="PropertyDetails" component={PropertyDetails} />
      <Stack.Screen name="Connections" component={Connections} />
    </Stack.Navigator>
  );
}