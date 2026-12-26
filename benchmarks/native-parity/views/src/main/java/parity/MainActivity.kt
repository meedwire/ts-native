package parity

import android.app.Activity
import android.content.Context
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView

class MainActivity : Activity() {
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        val list = RecyclerView(this)
        list.setBackgroundColor(0xFFF1F4F8.toInt())
        list.layoutManager = LinearLayoutManager(this)
        list.setHasFixedSize(true)
        list.itemAnimator = null
        list.adapter = Orders(
            Typeface.createFromAsset(assets, "Roboto-Regular.ttf"), Typeface.createFromAsset(assets, "Roboto-Bold.ttf"),
        )
        setContentView(list)
    }
}

private class Orders(val regular: Typeface, val bold: Typeface) : RecyclerView.Adapter<Card>() {
    var selected = 0

    init { setHasStableIds(true) }

    override fun getItemCount() = ORDERS.size
    override fun getItemId(position: Int) = ORDERS[position].id.toLong()

    override fun onCreateViewHolder(parent: ViewGroup, type: Int): Card {
        val card = Card(parent.context, regular, bold)
        card.body.setOnClickListener {
            val before = selected
            selected = card.itemId.toInt()
            if (before != 0) notifyItemChanged(before - 1)
            notifyItemChanged(selected - 1)
        }
        return card
    }

    override fun onBindViewHolder(card: Card, position: Int) = card.bind(ORDERS[position], selected)
}

private class Card(context: Context, regular: Typeface, bold: Typeface) : RecyclerView.ViewHolder(FrameLayout(context)) {
    private val density = context.resources.displayMetrics.density
    private fun dp(value: Int) = Math.round(value * density)
    private fun shape(radius: Int) = GradientDrawable().apply { cornerRadius = radius * density }

    private val cardShape = shape(12)
    private val pillShape = shape(10)
    val body = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        background = cardShape
        setPadding(dp(12), dp(12), dp(12), dp(12))
    }

    private fun text(font: Typeface, size: Float, line: Int, color: Int) = TextView(itemView.context).apply {
        typeface = font
        includeFontPadding = false
        setTextSize(TypedValue.COMPLEX_UNIT_SP, size)
        setTextColor(color)
        maxLines = 1
        ellipsize = TextUtils.TruncateAt.END
        gravity = Gravity.CENTER_VERTICAL
        height = dp(line)
    }

    private fun line(top: Int, left: TextView, right: TextView, lead: TextView? = null) {
        val row = LinearLayout(itemView.context)
        row.gravity = Gravity.CENTER_VERTICAL
        if (lead != null) row.addView(lead, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { marginEnd = dp(8) })
        row.addView(left, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f).apply { marginEnd = dp(8) })
        row.addView(right, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT))
        body.addView(row, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = dp(top) })
    }

    private fun small() = text(regular0, 12f, 16, 0xFF868686.toInt())
    private fun strong() = text(bold0, 15f, 20, 0xFF192B40.toInt())
    private val regular0 = regular
    private val bold0 = bold
    private val pill = text(regular, 13f, 26, 0).apply { background = pillShape; setPadding(dp(10), 0, dp(10), 0) }
    private val number = small()
    private val created = small()
    private val client = strong()
    private val total = strong()
    private val phone = small()
    private val payment = small()
    private val source = small()
    private val items = small()
    private val product = text(regular, 13f, 18, 0xFF53677E.toInt())

    init {
        line(0, number, created, pill)
        line(6, client, total)
        line(6, phone, payment)
        line(6, source, items)
        body.addView(product, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = dp(6) })
        val slot = itemView as FrameLayout
        slot.layoutParams = RecyclerView.LayoutParams(MATCH_PARENT, dp(152))
        slot.setPadding(dp(12), dp(4), dp(12), dp(4))
        slot.addView(body, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
    }

    fun bind(order: Order, selected: Int) {
        cardShape.setColor(if (order.id == selected) 0xFFDCECFF.toInt() else 0xFFFFFFFF.toInt())
        pillShape.setColor(order.pill)
        pill.setTextColor(order.pillText)
        pill.text = order.status
        number.text = "#" + order.id
        created.text = order.created
        client.text = order.client
        total.text = order.total
        phone.text = order.phone
        payment.text = order.payment
        source.text = order.source
        items.text = order.items
        product.text = order.product
    }
}
