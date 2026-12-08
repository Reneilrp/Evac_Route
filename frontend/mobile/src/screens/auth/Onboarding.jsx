import { useState, useRef, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Animated,
  useWindowDimensions,
} from 'react-native';
import { QrCode, Map, Radio, WifiOff } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import PrimaryButton from '../../components/common/PrimaryButton';
import { useAuth } from '../../context/AuthContext';
import { useTheme, useThemedStyles } from '../../context/ThemeContext';
import { getStyles } from '../../styles/Onboarding.styles';

const getSlides = (colors) => [
  {
    icon: QrCode,
    iconColor: colors.primary,
    iconBg: colors.primaryGlow,
    iconBorder: colors.primary,
    title: 'Your Family, Protected',
    subtitle:
      'Register your household once with a verified email and digital QR code. Shelter staff scan it to check you in immediately — no paperwork, no delays.',
  },
  {
    icon: Map,
    iconColor: colors.successLight,
    iconBg: colors.successBg,
    iconBorder: colors.success,
    title: 'Real-Time Hazard Maps',
    subtitle:
      'See active flood zones, blocked roads, and safe evacuation routes on a live map — even offline. The system finds the safest path for your transport type.',
  },
  {
    icon: Radio,
    iconColor: colors.warning,
    iconBg: colors.warningBg,
    iconBorder: colors.warning,
    title: 'LGU Connected',
    subtitle:
      'Zamboanga City DRRM & CSWDO teams track family safety status in real time so responders know exactly who is safe and who needs urgent rescue.',
  },
];

export default function Onboarding({ navigation }) {
  const { width } = useWindowDimensions();
  const { enterOfflineGuestMode } = useAuth();
  const { colors, isDarkMode } = useTheme();
  const styles = useThemedStyles(getStyles);
  const insets = useSafeAreaInsets();
  const [currentSlide, setCurrentSlide] = useState(0);
  const scrollRef = useRef(null);
  const SLIDES = getSlides(colors);

  const fadeAnimsRef = useRef(SLIDES.map(() => new Animated.Value(0)));
  const scaleAnimsRef = useRef(SLIDES.map(() => new Animated.Value(0.88)));

  const animateSlide = useCallback((index) => {
    const fadeAnims = fadeAnimsRef.current;
    const scaleAnims = scaleAnimsRef.current;

    fadeAnims.forEach((anim) => anim.setValue(0));
    scaleAnims.forEach((anim) => anim.setValue(0.88));

    Animated.parallel([
      Animated.timing(fadeAnims[index], { toValue: 1, duration: 320, useNativeDriver: true }),
      Animated.spring(scaleAnims[index], { toValue: 1, useNativeDriver: true, speed: 14, bounciness: 4 }),
    ]).start();
  }, []);

  useEffect(() => {
    animateSlide(0);
  }, [animateSlide]);

  const handleScroll = (event) => {
    const slideIndex = Math.round(event.nativeEvent.contentOffset.x / width);
    if (slideIndex !== currentSlide && slideIndex >= 0 && slideIndex < SLIDES.length) {
      setCurrentSlide(slideIndex);
      animateSlide(slideIndex);
    }
  };

  const goToSlide = (index) => {
    scrollRef.current?.scrollTo({ x: index * width, animated: true });
    setCurrentSlide(index);
    animateSlide(index);
  };

  const completeOnboarding = async () => {
    await AsyncStorage.setItem('hasOnboarded', 'true');
    navigation.replace('Login');
  };

  const handleEmergencyBypass = async () => {
    await AsyncStorage.setItem('hasOnboarded', 'true');
    enterOfflineGuestMode();
  };

  const isLastSlide = currentSlide === SLIDES.length - 1;

  return (
    <View
      style={[
        styles.container,
        {
          paddingTop: insets.top,
          paddingBottom: Math.max(insets.bottom, 16),
        },
      ]}
    >
      {/* Emergency 1-Tap Bypass for users installing during an active hazard */}
      <View style={styles.topActions}>
        <TouchableOpacity
          onPress={handleEmergencyBypass}
          activeOpacity={0.8}
          style={styles.emergencySkipBtn}
          accessibilityRole="button"
          accessibilityLabel="Open offline emergency map immediately"
        >
          <WifiOff size={14} color={isDarkMode ? '#f87171' : '#dc2626'} />
          <Text style={styles.emergencySkipText}>Offline Map Now</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={handleScroll}
        style={styles.slideContainer}
      >
        {SLIDES.map((slide, index) => {
          const IconComponent = slide.icon;
          return (
            <View key={index} style={[styles.slide, { width }]}>
              <Animated.View
                style={[
                  styles.iconCircle,
                  {
                    backgroundColor: slide.iconBg,
                    borderColor: slide.iconBorder,
                    opacity: fadeAnimsRef.current[index],
                    transform: [{ scale: scaleAnimsRef.current[index] }],
                  },
                ]}
              >
                <IconComponent size={58} color={slide.iconColor} />
              </Animated.View>
              <Animated.View style={{ opacity: fadeAnimsRef.current[index] }}>
                <Text style={styles.slideTitle}>{slide.title}</Text>
                <Text style={styles.slideSubtitle}>{slide.subtitle}</Text>
              </Animated.View>
            </View>
          );
        })}
      </ScrollView>

      <View style={styles.footer}>
        <View style={styles.dotsRow}>
          {SLIDES.map((_, i) => (
            <View
              key={i}
              style={[styles.dot, i === currentSlide ? styles.dotActive : styles.dotInactive]}
            />
          ))}
        </View>

        <View style={styles.buttonRow}>
          <TouchableOpacity
            onPress={completeOnboarding}
            style={styles.skipBtn}
            accessibilityRole="button"
            accessibilityLabel="Skip onboarding"
          >
            <Text style={styles.skipText}>Skip</Text>
          </TouchableOpacity>

          <View style={styles.nextButton}>
            <PrimaryButton
              title={isLastSlide ? 'GET STARTED' : 'NEXT'}
              onPress={() => {
                if (isLastSlide) {
                  completeOnboarding();
                } else {
                  goToSlide(currentSlide + 1);
                }
              }}
              variant="primary"
              size="medium"
            />
          </View>
        </View>
      </View>
    </View>
  );
}
