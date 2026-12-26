import type { UINode } from "@meedwire/ts-native-ui";
import { Pressable, Text, View } from "@meedwire/ts-native-ui-react-native";

export function projectRow(index: number, select: () => void): UINode {
  const variant = index % 3;
  const style = variant === 0 ? "lab-progress" : variant === 1 ? "lab-done" : "lab-review";
  const title = variant === 0 ? "Studio North" : variant === 1 ? "Blue Harbor" : "Luna Labs";
  const initials = variant === 0 ? "SN" : variant === 1 ? "BH" : "LL";
  const status = variant === 0 ? "In progress" : variant === 1 ? "Delivered" : "Review";
  const percent = variant === 0 ? "65%" : variant === 1 ? "100%" : "85%";
  return (
    <Pressable nativeID={"lab-row-" + index} className={"lab-project " + style} onPress={select}>
      <View className="lab-project-card">
        <View className="lab-project-head">
          <View className="lab-avatar"><Text className="lab-initials">{initials}</Text></View>
          <View className="lab-project-name">
            <Text className="lab-client">{title}</Text>
            <Text className="lab-number">{"Project " + (index + 1)}</Text>
          </View>
          <View className="lab-badge"><Text className="lab-status">{status}</Text></View>
        </View>
        <View className="lab-project-foot">
          <View className="lab-track"><View className="lab-fill" /></View>
          <Text className="lab-percent">{percent}</Text>
        </View>
      </View>
    </Pressable>
  );
}
