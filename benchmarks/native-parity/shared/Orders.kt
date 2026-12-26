package parity

// Keep in step with ../ts/orders.ts. orders.test.ts compares both tables.
class Order(
    val id: Int, val status: String, val pill: Int, val pillText: Int, val created: String,
    val client: String, val total: String, val phone: String, val payment: String,
    val source: String, val items: String, val product: String,
)

private val STATUS = arrayOf("Criado", "Aguardando", "Pago", "Em preparo", "Concluído", "Cancelado")
private val PILL = intArrayOf(0xFF1976D2.toInt(), 0xFFF57C00.toInt(), 0xFF00796B.toInt(), 0xFFFFEB3B.toInt(), 0xFF388E3C.toInt(), 0xFFD32F2F.toInt())
private val SOURCE = arrayOf("Balcão", "Aplicativo", "Site", "Telefone")
private val MODE = arrayOf("Entrega", "Retirada", "Mesa")
private val FIRST = arrayOf("Ana", "Bruno", "Carla", "Diego", "Elisa", "Fabio", "Gabriela", "Hugo", "Isabela", "Jorge", "Larissa", "Marcos")
private val LAST = arrayOf("Almeida", "Barbosa", "Cardoso", "Dias", "Esteves", "Ferreira", "Gomes", "Henriques", "Lima", "Moura")
private val PAYMENT = arrayOf("Pix", "Cartão", "Dinheiro")
private val PRODUCT = arrayOf(
    "Sanduiche artesanal com queijo", "Pizza grande de calabresa", "Combo familia com refrigerante", "Salada da casa",
    "Batata frita com cheddar e bacon", "Suco natural de laranja", "Prato executivo de frango grelhado", "Torta de limao",
)

private fun pad(value: Int) = if (value < 10) "0$value" else "$value"

fun order(i: Int): Order {
    val s = i % 6
    val cents = 1500 + (i * 1237) % 28000
    val count = 1 + i % 5
    return Order(
        id = i, status = STATUS[s], pill = PILL[s], pillText = if (s == 3) 0xFF212121.toInt() else 0xFFFFFFFF.toInt(),
        created = "21/12/2026 " + pad(i % 24) + ":" + pad((i * 7) % 60),
        client = FIRST[(i * 7) % 12] + " " + LAST[(i * 3) % 10],
        total = "R$ " + cents / 100 + "," + pad(cents % 100),
        phone = "(11) 9" + (1000 + (i * 37) % 9000) + "-" + (1000 + (i * 91) % 9000),
        payment = PAYMENT[i % 3], source = SOURCE[i % 4] + " - " + MODE[(i / 4) % 3],
        items = if (count == 1) "1 item" else "$count itens", product = PRODUCT[(i * 3) % 8],
    )
}

val ORDERS: List<Order> = List(1000) { order(it + 1) }
