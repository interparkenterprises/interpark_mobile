// src/screens/ProfileRouter.js
// Shows the profile screen that matches the signed-in user:
//   CLIENT            -> Profile (clients / tenants)
//   AGENT / LANDLORD  -> AgentProfile (it adapts its wording and fields)

import React from 'react';

import { useAuth } from '../contexts/AuthContext';
import { getAccountKind } from '../utils/roles';
import AgentProfile from './AgentProfile';
import Profile from './Profile';

export default function ProfileRouter() {
  const { user } = useAuth();
  const kind = getAccountKind(user);

  return kind === 'CLIENT' ? <Profile /> : <AgentProfile />;
}