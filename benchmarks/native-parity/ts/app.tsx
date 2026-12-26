import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { FlatList, Pressable, Text, View } from "@meedwire/ts-native-ui-react-native";
import "@meedwire/ts-native-ui-react-native/style.css";
import "./app.css";
import { orders, type Order } from "./orders";

const selected = signal(0);

function OrderCard(props: { order: Order }): UINode {
  const order = props.order;
  return (
    <View className="slot">
      <Pressable className={selected.get() === order.id ? "card selected" : "card"} onPress={() => selected.set(order.id)}>
        <View className="line">
          <View className={"pill " + order.tone}>
            <Text className={order.tone === "preparing" ? "pill-text dark" : "pill-text"}>{order.status}</Text>
          </View>
          <Text className="small grow one">{"#" + order.id}</Text>
          <Text className="small">{order.created}</Text>
        </View>
        <View className="line">
          <Text className="strong grow one">{order.client}</Text>
          <Text className="strong">{order.total}</Text>
        </View>
        <View className="line">
          <Text className="small grow one">{order.phone}</Text>
          <Text className="small">{order.payment}</Text>
        </View>
        <View className="line">
          <Text className="small grow one">{order.source}</Text>
          <Text className="small">{order.items}</Text>
        </View>
        <Text className="product one">{order.product}</Text>
      </Pressable>
    </View>
  );
}

export default function App(): UINode {
  return (
    <FlatList
      nativeID="orders"
      className="list"
      data={orders}
      estimatedItemSize={152}
      keyExtractor={(order: Order) => String(order.id)}
      renderItem={({ item }) => <OrderCard order={item} />}
    />
  );
}
