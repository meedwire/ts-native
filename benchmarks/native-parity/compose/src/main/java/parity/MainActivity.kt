package parity

import android.graphics.Typeface
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private val CARD = RoundedCornerShape(12.dp)
private val PILL = RoundedCornerShape(10.dp)

private class Styles(regular: FontFamily, bold: FontFamily) {
    val pill = TextStyle(fontFamily = regular, fontSize = 13.sp, lineHeight = 18.sp)
    val strong = TextStyle(fontFamily = bold, fontSize = 15.sp, lineHeight = 20.sp, color = Color(0xFF192B40))
    val small = TextStyle(fontFamily = regular, fontSize = 12.sp, lineHeight = 16.sp, color = Color(0xFF868686))
    val product = TextStyle(fontFamily = regular, fontSize = 13.sp, lineHeight = 18.sp, color = Color(0xFF53677E))
}

class MainActivity : ComponentActivity() {
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        val styles = Styles(
            FontFamily(Typeface.createFromAsset(assets, "Roboto-Regular.ttf")),
            FontFamily(Typeface.createFromAsset(assets, "Roboto-Bold.ttf")),
        )
        setContent {
            var selected by remember { mutableIntStateOf(0) }
            LazyColumn(Modifier.fillMaxSize().background(Color(0xFFF1F4F8))) {
                items(ORDERS, key = { it.id }, contentType = { 0 }) { order ->
                    OrderCard(order, selected == order.id, styles) { selected = order.id }
                }
            }
        }
    }
}

@Composable
private fun Line(content: @Composable androidx.compose.foundation.layout.RowScope.() -> Unit) {
    Row(
        Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically, content = content,
    )
}

@Composable
private fun Pair(left: String, right: String, style: TextStyle) {
    Line {
        BasicText(left, Modifier.weight(1f), style, overflow = TextOverflow.Ellipsis, maxLines = 1)
        BasicText(right, style = style, maxLines = 1)
    }
}

@Composable
private fun OrderCard(order: Order, selected: Boolean, styles: Styles, onClick: () -> Unit) {
    Box(Modifier.fillMaxWidth().height(152.dp).padding(horizontal = 12.dp, vertical = 4.dp)) {
        Column(
            Modifier.fillMaxSize().background(if (selected) Color(0xFFDCECFF) else Color.White, CARD)
                .clickable(interactionSource = null, indication = null, onClick = onClick).padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Line {
                BasicText(
                    order.status, Modifier.background(Color(order.pill), PILL).padding(horizontal = 10.dp, vertical = 4.dp),
                    styles.pill.copy(color = Color(order.pillText)), maxLines = 1,
                )
                BasicText("#" + order.id, Modifier.weight(1f), styles.small, overflow = TextOverflow.Ellipsis, maxLines = 1)
                BasicText(order.created, style = styles.small, maxLines = 1)
            }
            Pair(order.client, order.total, styles.strong)
            Pair(order.phone, order.payment, styles.small)
            Pair(order.source, order.items, styles.small)
            BasicText(order.product, style = styles.product, overflow = TextOverflow.Ellipsis, maxLines = 1)
        }
    }
}
