import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
} from 'react-native';
import axios from 'axios';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../contexts/AuthContext';
import { API_BASE_URL } from '../config/api';

/* axiosSetup adds the Bearer token to every call to our API and refreshes it on 401. */
const authedRequest = (config) => axios(config);

const parsePrice = (price) => {
  if (price === null || price === undefined) return 0;
  if (typeof price === 'object') {
    return Number(price.$numberDouble ?? price.$numberInt ?? price.value ?? 0) || 0;
  }
  if (typeof price === 'string') return Number(price.replace(/[^0-9.-]/g, '')) || 0;
  return Number(price) || 0;
};

export default function Preferences() {
  const navigation = useNavigation();
  const { user, isLoading: authLoading } = useAuth();
  const userId = user?.id ? String(user.id) : null;

  const [favorites, setFavorites] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const fetchFavorites = useCallback(
    async (isRefresh = false) => {
      if (!userId) return;
      isRefresh ? setIsRefreshing(true) : setLoading(true);
      try {
        const response = await authedRequest({
          method: 'get',
          url: `${API_BASE_URL}/api/favorites/${userId}`,
        });
        setFavorites(
          Array.isArray(response.data?.favorites) ? response.data.favorites : []
        );
      } catch (error) {
        console.error('Error fetching favorites:', error?.response?.data || error?.message);
        Alert.alert('Error', 'Failed to fetch favorites');
      } finally {
        setLoading(false);
        setIsRefreshing(false);
      }
    },
    [userId]
  );

  const removeFavorite = async (propertyId) => {
    const previous = favorites;
    // Optimistic removal
    setFavorites((cur) => cur.filter((item) => item.property?.id !== propertyId));
    try {
      await authedRequest({
        method: 'delete',
        url: `${API_BASE_URL}/api/favorites/remove`,
        data: { userId, propertyId },
      });
    } catch (error) {
      console.error('Error removing favorite:', error?.response?.data || error?.message);
      setFavorites(previous); // roll back
      Alert.alert('Error', 'Failed to update favorite');
    }
  };

  // Load once auth is ready, and refresh whenever the screen regains focus.
  useEffect(() => {
    if (!authLoading && !userId) setLoading(false);
  }, [authLoading, userId]);

  useFocusEffect(
    useCallback(() => {
      if (!authLoading && userId) fetchFavorites();
    }, [authLoading, userId, fetchFavorites])
  );

  const handlePropertyClick = (property) => {
    navigation.navigate('PropertiesList', {
      propertyId: property.id,
      propertyTitle: property.title,
    });
  };

  const renderFavorite = ({ item }) => {
    const property = item.property;
    if (!property) return null;
    const price = parsePrice(property.price);

    return (
      <TouchableOpacity onPress={() => handlePropertyClick(property)}>
        <View style={styles.propertyCard}>
          <Text style={styles.propertyTitle}>{property.title}</Text>
          <Text style={styles.propertyLocation}>{property.location}</Text>
          <Text style={styles.propertyPrice}>
            {price > 0 ? `Ksh ${price.toLocaleString('en-US')}` : 'Price on request'}
          </Text>
          <TouchableOpacity
            onPress={() => removeFavorite(property.id)}
            style={styles.favoriteIconContainer}
            accessibilityRole="button"
            accessibilityLabel={`Remove ${property.title} from favorites`}
          >
            <Ionicons name="heart" size={30} color="#005478" style={styles.favoriteIcon} />
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>My Favorites</Text>
      {loading ? (
        <ActivityIndicator size="large" color="#005478" />
      ) : favorites.length > 0 ? (
        <FlatList
          data={favorites}
          renderItem={renderFavorite}
          keyExtractor={(item) => item.favoriteId}
          refreshing={isRefreshing}
          onRefresh={() => fetchFavorites(true)}
        />
      ) : (
        <Text style={styles.noFavoritesText}>No favorites yet.</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#E0E0E0', paddingTop: 20, paddingHorizontal: 10 },
  title: { fontSize: 24, fontWeight: 'bold', color: '#231f20', marginBottom: 10, marginTop: 30 },
  propertyCard: {
    marginBottom: 15,
    backgroundColor: '#333',
    borderRadius: 8,
    padding: 15,
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  propertyTitle: { fontSize: 18, fontWeight: 'bold', color: '#ffffff' },
  propertyLocation: { fontSize: 16, color: '#bbb', marginVertical: 5 },
  propertyPrice: { fontSize: 16, color: '#ffffff' },
  favoriteIconContainer: { position: 'absolute', top: 10, right: 10 },
  favoriteIcon: { backgroundColor: 'rgba(255,255,255,0.85)', borderRadius: 18, padding: 4 },
  noFavoritesText: { color: '#231f20', fontSize: 16, textAlign: 'center', marginTop: 20 },
});