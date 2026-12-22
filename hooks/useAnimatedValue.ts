import { useState } from "react";
import { Animated } from "react-native";

/**
 * Returns a stable Animated.Value for the lifetime of the component.
 *
 * \`useRef(new Animated.Value(x)).current\` reads a ref during render, which the
 * react-hooks lint rules (and React Compiler) reject because refs are not render
 * inputs. A lazy useState initializer produces the same single instance without
 * touching a ref, so animation targets keep their identity across renders.
 */
export function useAnimatedValue(initialValue: number): Animated.Value {
  const [value] = useState(() => new Animated.Value(initialValue));
  return value;
}

export default useAnimatedValue;
